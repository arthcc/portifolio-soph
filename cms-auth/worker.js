/**
 * Login do modo edição do site (/admin) com Google, via Firebase Auth.
 *
 *   POST /session        troca o ID token do Firebase por uma sessão deste worker
 *   *    /api/v3/*       proxy da API REST do GitHub, só para GITHUB_REPO
 *
 * Nenhuma chave do GitHub chega ao navegador: o site só recebe a sessão
 * assinada por este worker. A cada pedido, o worker confere a sessão e se o
 * e-mail ainda está em ALLOWED_EMAILS, e fala com o GitHub usando um token de
 * instalação do GitHub App (vale 1 h, só para GITHUB_REPO).
 */

const SESSION_DAYS = 14
const GITHUB = "https://api.github.com"
const FIREBASE_JWKS =
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"

const list = (value) =>
  String(value ?? "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...headers },
  })

/* ---------------- base64url / bytes ---------------- */

const enc = new TextEncoder()
const dec = new TextDecoder()

const toB64url = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "")

const fromB64url = (text) => {
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/")
  const raw = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4))
  return Uint8Array.from(raw, (char) => char.charCodeAt(0))
}

const jsonPart = (part) => JSON.parse(dec.decode(fromB64url(part)))

/* ---------------- sessões do worker (HMAC) ---------------- */

const hmacKey = (secret) =>
  crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ])

async function createSession(user, env) {
  const payload = toB64url(
    enc.encode(JSON.stringify({ ...user, exp: Math.floor(Date.now() / 1000) + SESSION_DAYS * 86400 })),
  )
  const signature = await crypto.subtle.sign("HMAC", await hmacKey(env.SESSION_SECRET), enc.encode(payload))
  return `${payload}.${toB64url(signature)}`
}

async function readSession(request, env) {
  const token = (request.headers.get("Authorization") ?? "").replace(/^(token|bearer)\s+/i, "")
  const [payload, signature] = token.split(".")
  if (!payload || !signature) return null
  const valid = await crypto.subtle.verify(
    "HMAC",
    await hmacKey(env.SESSION_SECRET),
    fromB64url(signature),
    enc.encode(payload),
  )
  if (!valid) return null
  const session = jsonPart(payload)
  if (session.exp < Date.now() / 1000) return null
  // Tirar o e-mail de ALLOWED_EMAILS corta o acesso na hora.
  if (!list(env.ALLOWED_EMAILS).includes(String(session.email).toLowerCase())) return null
  return session
}

/* ---------------- Firebase ID token ---------------- */

async function verifyFirebaseToken(idToken, env) {
  const [headerPart, payloadPart, signaturePart] = String(idToken).split(".")
  if (!signaturePart) throw new Error("token inválido")
  const header = jsonPart(headerPart)
  const claims = jsonPart(payloadPart)
  if (header.alg !== "RS256") throw new Error("token inválido")

  const { keys } = await (await fetch(FIREBASE_JWKS, { cf: { cacheTtl: 3600 } })).json()
  const jwk = keys.find((key) => key.kid === header.kid)
  if (!jwk) throw new Error("chave do token desconhecida")
  const key = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  )
  const valid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    fromB64url(signaturePart),
    enc.encode(`${headerPart}.${payloadPart}`),
  )
  const now = Date.now() / 1000
  const project = env.FIREBASE_PROJECT_ID
  if (
    !valid ||
    claims.aud !== project ||
    claims.iss !== `https://securetoken.google.com/${project}` ||
    !claims.sub ||
    claims.exp < now ||
    claims.iat > now + 60
  ) {
    throw new Error("token inválido")
  }
  if (!claims.email || !claims.email_verified) throw new Error("e-mail não verificado")
  return claims
}

/* ---------------- GitHub App ---------------- */

/** GitHub entrega a chave em PKCS#1; o WebCrypto só importa PKCS#8. */
function pkcs8FromPem(pem) {
  const text = pem.replace(/\\n/g, "\n")
  const body = Uint8Array.from(
    atob(text.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "")),
    (char) => char.charCodeAt(0),
  )
  if (!text.includes("BEGIN RSA PRIVATE KEY")) return body
  const length = (n) => {
    if (n < 128) return [n]
    const bytes = []
    for (; n > 0; n >>= 8) bytes.unshift(n & 255)
    return [0x80 | bytes.length, ...bytes]
  }
  const version = [0x02, 0x01, 0x00]
  const rsaAlgorithm = [
    0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00,
  ]
  const octet = [0x04, ...length(body.length)]
  const inner = version.length + rsaAlgorithm.length + octet.length + body.length
  const out = new Uint8Array(1 + length(inner).length + inner)
  out.set([0x30, ...length(inner), ...version, ...rsaAlgorithm, ...octet])
  out.set(body, out.length - body.length)
  return out
}

async function appJwt(env) {
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pkcs8FromPem(env.GITHUB_APP_PRIVATE_KEY),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  )
  const now = Math.floor(Date.now() / 1000)
  const head = toB64url(enc.encode(JSON.stringify({ alg: "RS256", typ: "JWT" })))
  const body = toB64url(
    enc.encode(JSON.stringify({ iat: now - 60, exp: now + 540, iss: String(env.GITHUB_APP_ID) })),
  )
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, enc.encode(`${head}.${body}`))
  return `${head}.${body}.${toB64url(signature)}`
}

const githubHeaders = (auth) => ({
  Authorization: auth,
  Accept: "application/vnd.github+json",
  "User-Agent": "sophia-cms-auth",
  "X-GitHub-Api-Version": "2022-11-28",
})

let cachedToken = { value: "", expiresAt: 0 }

async function installationToken(env) {
  if (cachedToken.expiresAt - Date.now() > 5 * 60 * 1000) return cachedToken.value
  const auth = `Bearer ${await appJwt(env)}`
  const install = await fetch(`${GITHUB}/repos/${env.GITHUB_REPO}/installation`, {
    headers: githubHeaders(auth),
  })
  if (!install.ok) throw new Error(`GitHub App não instalado no repositório (${install.status})`)
  const { id } = await install.json()
  const created = await fetch(`${GITHUB}/app/installations/${id}/access_tokens`, {
    method: "POST",
    headers: githubHeaders(auth),
    body: JSON.stringify({ repositories: [env.GITHUB_REPO.split("/")[1]] }),
  })
  if (!created.ok) throw new Error(`não deu pra gerar o token do GitHub (${created.status})`)
  const { token, expires_at } = await created.json()
  cachedToken = { value: token, expiresAt: Date.parse(expires_at) }
  return token
}

/* ---------------- CORS ---------------- */

function corsHeaders(request, env) {
  const origin = request.headers.get("Origin")
  if (!origin || !list(env.ALLOWED_ORIGINS).includes(origin.toLowerCase())) return {}
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
    "Access-Control-Allow-Headers":
      request.headers.get("Access-Control-Request-Headers") ?? "Authorization, Content-Type, Accept",
    "Access-Control-Expose-Headers":
      "Retry-After, X-RateLimit-Remaining, X-RateLimit-Reset",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  }
}

/* ---------------- proxy da API do GitHub ---------------- */

const FORWARD_HEADERS = ["accept", "content-type"]

/**
 * Only the calls the edit mode makes (src/editor/api.ts), each with its method.
 * Paths are relative to /repos/<GITHUB_REPO>.
 */
const SHA = "[0-9a-f]{40}"
const ALLOWED_CALLS = [
  ["GET", /^\/contents\/content\/(fotografia|design)\.json$/],
  ["GET", /^\/git\/ref\/heads\/main$/],
  ["GET", new RegExp(`^/git/commits/${SHA}$`)],
  ["POST", /^\/git\/blobs$/],
  ["POST", /^\/git\/trees$/],
  ["POST", /^\/git\/commits$/],
  ["PATCH", /^\/git\/refs\/heads\/main$/],
]

/** Files a published edit may write or delete. */
const WRITABLE = [
  /^content\/(fotografia|design)\.json$/,
  /^public\/images\/[a-z0-9_-]+(\/[a-z0-9_-]+)*\/[a-z0-9_.-]+\.(jpe?g|png|webp)$/i,
]

const treeIsAllowed = (body) =>
  Array.isArray(body?.tree) &&
  body.tree.every(
    (entry) =>
      typeof entry?.path === "string" &&
      !entry.path.split("/").some((part) => part === ".." || part === ".") &&
      entry.mode === "100644" &&
      entry.type === "blob" &&
      WRITABLE.some((pattern) => pattern.test(entry.path)),
  )

/** Files of a tree, path -> "mode sha". */
async function treeFiles(sha, env, headers) {
  const response = await fetch(`${GITHUB}/repos/${env.GITHUB_REPO}/git/trees/${sha}?recursive=1`, { headers })
  if (!response.ok) throw new Error(`tree ${sha} not readable (${response.status})`)
  const data = await response.json()
  if (data.truncated) throw new Error("tree too large to check")
  const files = new Map()
  for (const entry of data.tree) if (entry.type !== "tree") files.set(entry.path, `${entry.mode} ${entry.sha}`)
  return files
}

async function getJson(url, headers) {
  const response = await fetch(url, { headers })
  if (!response.ok) throw new Error(`GitHub ${response.status}`)
  return response.json()
}

/**
 * Checks a write before it reaches GitHub; returns why it is refused, or "".
 *   trees:   new entries only touch WRITABLE paths
 *   commits: exactly one parent, the current main, and the tree differs from
 *            main's only in WRITABLE paths (so an old or foreign tree is refused)
 *   ref:     only { sha } — no force, so GitHub accepts fast-forwards only
 */
async function checkWrite(path, body, env, headers) {
  if (path === "/git/blobs") {
    return Object.keys(body).every((key) => key === "content" || key === "encoding") ? "" : "Unexpected fields"
  }
  if (path === "/git/trees") return treeIsAllowed(body) ? "" : "Path not allowed"
  if (path === "/git/refs/heads/main") {
    const keys = Object.keys(body)
    return keys.length === 1 && keys[0] === "sha" && /^[0-9a-f]{40}$/.test(body.sha) ? "" : "Only a fast-forward to a sha"
  }
  if (path === "/git/commits") {
    const keys = Object.keys(body)
    if (!keys.every((key) => ["message", "tree", "parents"].includes(key))) return "Unexpected fields"
    if (typeof body.tree !== "string" || !/^[0-9a-f]{40}$/.test(body.tree)) return "Invalid tree"
    const main = await getJson(`${GITHUB}/repos/${env.GITHUB_REPO}/git/ref/heads/main`, headers)
    if (!Array.isArray(body.parents) || body.parents.length !== 1 || body.parents[0] !== main.object.sha) {
      return "Parent must be the current main"
    }
    const parent = await getJson(`${GITHUB}/repos/${env.GITHUB_REPO}/git/commits/${main.object.sha}`, headers)
    const [before, after] = await Promise.all([
      treeFiles(parent.tree.sha, env, headers),
      treeFiles(body.tree, env, headers),
    ])
    for (const file of new Set([...before.keys(), ...after.keys()])) {
      if (before.get(file) !== after.get(file) && !WRITABLE.some((pattern) => pattern.test(file))) {
        return `Change outside the editable files: ${file}`
      }
    }
    return ""
  }
  return "Not allowed"
}

async function proxy(request, env, url, cors) {
  const session = await readSession(request, env)
  if (!session) return json({ message: "Bad credentials" }, 401, cors)

  const repoPrefix = `/api/v3/repos/${env.GITHUB_REPO}`
  const raw = url.pathname
  // Encoded or dot segments could slip past the patterns below.
  if (/%|\/\.\.?(\/|$)/.test(raw) || raw.slice(0, repoPrefix.length).toLowerCase() !== repoPrefix.toLowerCase()) {
    return json({ message: "Not Found" }, 404, cors)
  }
  const path = raw.slice(repoPrefix.length)
  const method = request.method
  if (!ALLOWED_CALLS.some(([allowedMethod, pattern]) => allowedMethod === method && pattern.test(path))) {
    return json({ message: "Not Found" }, 404, cors)
  }

  const headers = githubHeaders(`token ${await installationToken(env)}`)

  let body
  if (method !== "GET") {
    body = await request.text()
    let parsed
    try {
      parsed = JSON.parse(body)
    } catch {
      return json({ message: "Invalid JSON" }, 400, cors)
    }
    const problem = await checkWrite(path, parsed, env, headers)
    if (problem) return json({ message: problem }, 403, cors)
  }
  // Only the file reads take a query (?ref=main).
  const search = path.startsWith("/contents/") ? `?ref=main` : ""

  for (const name of FORWARD_HEADERS) {
    const value = request.headers.get(name)
    if (value) headers[name] = value
  }
  const upstream = await fetch(`${GITHUB}/repos/${env.GITHUB_REPO}${path}${search}`, {
    method,
    headers,
    body,
  })

  const responseHeaders = new Headers(upstream.headers)
  responseHeaders.delete("set-cookie")
  for (const [name, value] of Object.entries(cors)) responseHeaders.set(name, value)
  return new Response(upstream.body, { status: upstream.status, headers: responseHeaders })
}

/* ---------------- roteamento ---------------- */

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    const cors = corsHeaders(request, env)

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors })

    try {
      if (url.pathname === "/session" && request.method === "POST") {
        if (!cors["Access-Control-Allow-Origin"]) return json({ error: "origem inválida" }, 403)
        const { idToken } = await request.json()
        const claims = await verifyFirebaseToken(idToken, env).catch((error) => {
          throw Object.assign(error, { status: 401 })
        })
        const email = claims.email.toLowerCase()
        if (!list(env.ALLOWED_EMAILS).includes(email)) {
          return json({ error: `${email} não tem acesso ao modo edição` }, 403, cors)
        }
        const token = await createSession(
          { email, name: claims.name ?? "", picture: claims.picture ?? "" },
          env,
        )
        return json({ token, email, name: claims.name ?? "" }, 200, cors)
      }

      if (url.pathname.startsWith("/api/v3/")) {
        return await proxy(request, env, url, cors)
      }

      return new Response("not found", { status: 404 })
    } catch (error) {
      return json({ error: error.message || "erro" }, error.status ?? 500, cors)
    }
  },
}
