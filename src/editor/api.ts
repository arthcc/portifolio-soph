/**
 * Talks to the worker in cms-auth/: Google sign-in (Firebase) gives a session,
 * and the worker relays the GitHub API calls for this one repository.
 */
import type { DesignContent, PhotographyContent } from "../content"
import { editorConfig } from "./config"

export type Session = { token: string; email: string; name: string }

const SESSION_KEY = "sophia-lino-editor"

export class SessionExpired extends Error {
  constructor() {
    super("sua sessão expirou, entra de novo")
  }
}

export function loadSession(): Session | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    return raw ? (JSON.parse(raw) as Session) : null
  } catch {
    return null
  }
}

export function clearSession() {
  try {
    localStorage.removeItem(SESSION_KEY)
  } catch {
    /* storage unavailable */
  }
}

export async function signIn(): Promise<Session> {
  const [{ initializeApp, getApps }, { getAuth, GoogleAuthProvider, signInWithPopup, signOut }] =
    await Promise.all([import("firebase/app"), import("firebase/auth")])
  const app = getApps()[0] ?? initializeApp(editorConfig.firebase)
  const auth = getAuth(app)
  const { user } = await signInWithPopup(auth, new GoogleAuthProvider())
  const idToken = await user.getIdToken()
  // From here on the worker's session is what counts.
  await signOut(auth)

  const response = await fetch(`${editorConfig.apiBase}/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ idToken }),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.error || "não deu pra entrar")
  const session: Session = { token: data.token, email: data.email, name: data.name }
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session))
  } catch {
    /* storage unavailable: session lasts until reload */
  }
  return session
}

async function github<T>(session: Session, path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${editorConfig.apiBase}/api/v3/repos/${editorConfig.repo}${path}`, {
    ...init,
    headers: {
      Authorization: `token ${session.token}`,
      Accept: "application/vnd.github+json",
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...init.headers,
    },
  })
  if (response.status === 401) {
    clearSession()
    throw new SessionExpired()
  }
  if (!response.ok) {
    const data = await response.json().catch(() => ({}))
    throw Object.assign(new Error(data.message || data.error || `erro ${response.status}`), {
      status: response.status,
    })
  }
  const type = response.headers.get("content-type") ?? ""
  return (type.includes("json") ? response.json() : response.text()) as Promise<T>
}

const PHOTOGRAPHY_FILE = "content/fotografia.json"
const DESIGN_FILE = "content/design.json"

/** Latest content on GitHub (the deployed site may be a few minutes behind). */
export async function fetchContent(session: Session) {
  const raw = (file: string) =>
    github<string>(session, `/contents/${file}?ref=${editorConfig.branch}`, {
      headers: { Accept: "application/vnd.github.raw+json" },
    }).then((text) => (typeof text === "string" ? JSON.parse(text) : text))
  const [photography, design] = await Promise.all([raw(PHOTOGRAPHY_FILE), raw(DESIGN_FILE)])
  return { photography: photography as PhotographyContent, design: design as DesignContent }
}

const toBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "")
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })

type PublishInput = {
  photography: PhotographyContent
  design: DesignContent
  uploads: Record<string, Blob>
  removed: string[]
  author: string
  onProgress: (message: string) => void
}

/** Everything goes in one commit, so the site rebuilds once. */
export async function publish(session: Session, input: PublishInput) {
  const { branch } = editorConfig
  const uploads = Object.entries(input.uploads)

  const blobs: { path: string; sha: string }[] = []
  for (const [index, [path, blob]] of uploads.entries()) {
    input.onProgress(`enviando imagens ${index + 1}/${uploads.length}…`)
    const { sha } = await github<{ sha: string }>(session, "/git/blobs", {
      method: "POST",
      body: JSON.stringify({ content: await toBase64(blob), encoding: "base64" }),
    })
    blobs.push({ path: `public${path}`, sha })
  }

  input.onProgress("publicando…")
  const tree = [
    {
      path: PHOTOGRAPHY_FILE,
      mode: "100644",
      type: "blob",
      content: `${JSON.stringify(input.photography, null, 2)}\n`,
    },
    { path: DESIGN_FILE, mode: "100644", type: "blob", content: `${JSON.stringify(input.design, null, 2)}\n` },
    ...blobs.map(({ path, sha }) => ({ path, mode: "100644", type: "blob", sha })),
    ...input.removed.map((path) => ({ path: `public${path}`, mode: "100644", type: "blob", sha: null })),
  ]

  // Retry if the branch moved while we were building the commit.
  for (let attempt = 0; ; attempt += 1) {
    const ref = await github<{ object: { sha: string } }>(session, `/git/ref/heads/${branch}`)
    const parent = await github<{ tree: { sha: string } }>(session, `/git/commits/${ref.object.sha}`)
    const newTree = await github<{ sha: string }>(session, "/git/trees", {
      method: "POST",
      body: JSON.stringify({ base_tree: parent.tree.sha, tree }),
    })
    const commit = await github<{ sha: string }>(session, "/git/commits", {
      method: "POST",
      body: JSON.stringify({
        message: `conteúdo: fotos e cartazes (por ${input.author})`,
        tree: newTree.sha,
        parents: [ref.object.sha],
      }),
    })
    try {
      await github(session, `/git/refs/heads/${branch}`, {
        method: "PATCH",
        body: JSON.stringify({ sha: commit.sha }),
      })
      return
    } catch (error) {
      if ((error as { status?: number }).status !== 422 || attempt >= 2) throw error
    }
  }
}
