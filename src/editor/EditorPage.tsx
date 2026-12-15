/**
 * Edit mode (/admin): Sophia signs in with Google and edits the photo and
 * poster piles right on the site — add, caption, reorder, remove — then
 * publishes everything in one go. Not linked from the site; lazy-loaded.
 */
import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react"
import type {
  DesignContent,
  PhotoEntry,
  PhotographyContent,
  PosterEntry,
} from "../content"
import {
  SessionExpired,
  clearSession,
  fetchContent,
  loadSession,
  publish,
  signIn,
  type Session,
} from "./api"
import { isEditorConfigured } from "./config"
import { draftStore, isDirty, useDraft, type Draft } from "./draft"
import { prepareImage } from "./images"
import { navigate } from "../navigate"
import "./editor.css"

type Section = "photography" | "design"
type AnyPile = PhotographyContent["piles"][number] | DesignContent["piles"][number]
type AnyItem = PhotoEntry | PosterEntry

const SECTIONS: { id: Section; label: string; href: string; noun: string }[] = [
  { id: "photography", label: "fotografia", href: "/#/fotografia", noun: "fotos" },
  { id: "design", label: "design", href: "/#/design", noun: "cartazes" },
]

const itemsOf = (pile: AnyPile): AnyItem[] => ("photos" in pile ? pile.photos : pile.posters)

const usedPaths = (content: { photography: PhotographyContent; design: DesignContent }) =>
  new Set([
    ...content.photography.piles.flatMap((pile) => pile.photos.map((photo) => photo.image)),
    ...content.design.piles.flatMap((pile) => pile.posters.map((poster) => poster.image)),
  ])

/** Applies a change to one section of the draft. */
function edit(section: Section, recipe: (piles: AnyPile[]) => void) {
  const draft = draftStore.get()
  if (!draft) return
  const content = structuredClone(draft[section])
  recipe(content.piles as AnyPile[])
  draftStore.set({ ...draft, [section]: content })
}

const move = <T,>(list: T[], from: number, to: number) => {
  if (to < 0 || to >= list.length || from === to) return
  const [item] = list.splice(from, 1)
  list.splice(to, 0, item)
}

/* ------------------------------------------------------------------ */

export default function EditorPage() {
  const [session, setSession] = useState<Session | null>(loadSession)
  const draft = useDraft()
  const [loadError, setLoadError] = useState("")

  useEffect(() => {
    if (!session || draftStore.get()) return
    let cancelled = false
    setLoadError("")
    fetchContent(session)
      .then((content) => {
        if (cancelled) return
        draftStore.set({
          base: structuredClone(content),
          photography: content.photography,
          design: content.design,
          uploads: {},
          previews: {},
        })
      })
      .catch((error) => {
        if (cancelled) return
        if (error instanceof SessionExpired) setSession(null)
        else setLoadError(error.message)
      })
    return () => {
      cancelled = true
    }
  }, [session])

  if (!isEditorConfigured()) {
    return (
      <Centered>
        <h1>modo edição</h1>
        <p>falta configurar o login: preencha src/editor/config.ts.</p>
      </Centered>
    )
  }
  if (!session) return <SignIn onSignedIn={setSession} />
  if (loadError) {
    return (
      <Centered>
        <h1>não deu pra carregar</h1>
        <p>{loadError}</p>
        <button type="button" className="ed-btn" onClick={() => window.location.reload()}>
          [tentar de novo]
        </button>
      </Centered>
    )
  }
  if (!draft) {
    return (
      <Centered>
        <p className="ed-blink">carregando as pilhas…</p>
      </Centered>
    )
  }
  return (
    <Editor
      draft={draft}
      session={session}
      onSignOut={() => {
        clearSession()
        setSession(null)
      }}
      onExpired={() => setSession(null)}
    />
  )
}

/* ------------------------------------------------------------------ */

function Centered({ children }: { children: ReactNode }) {
  return (
    <div className="ed-root ed-centered">
      <div className="ed-centered-box">{children}</div>
    </div>
  )
}

function SignIn({ onSignedIn }: { onSignedIn: (session: Session) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  const go = async () => {
    setBusy(true)
    setError("")
    try {
      onSignedIn(await signIn())
    } catch (caught) {
      const code = (caught as { code?: string }).code
      setError(
        code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request"
          ? ""
          : code === "auth/popup-blocked"
            ? "o navegador bloqueou o popup: libera e tenta de novo"
            : (caught as Error).message,
      )
      setBusy(false)
    }
  }

  return (
    <Centered>
      <img className="ed-doodle" src="/brand/doodle.png" alt="" />
      <h1>modo edição</h1>
      <button type="button" className="ed-btn ed-btn--big" onClick={go} disabled={busy}>
        {busy ? "entrando…" : "entrar com google"}
      </button>
      <p className="ed-error" role="status">
        {error}
      </p>
      <a className="ed-link" href="/">
        ← voltar pro site
      </a>
    </Centered>
  )
}

/* ------------------------------------------------------------------ */

type EditorProps = {
  draft: Draft
  session: Session
  onSignOut: () => void
  onExpired: () => void
}

function Editor({ draft, session, onSignOut, onExpired }: EditorProps) {
  const [section, setSection] = useState<Section>("photography")
  const [selected, setSelected] = useState<Record<Section, number>>({ photography: 0, design: 0 })
  const [status, setStatus] = useState("")
  const [busy, setBusy] = useState(false)
  const [preparing, setPreparing] = useState(0)
  const [confirm, setConfirm] = useState<"" | "pile" | "reset">("")
  const [fileOver, setFileOver] = useState(false)
  /** reordering with the mouse: the card follows the pointer and drops on another */
  const [drag, setDrag] = useState<{
    from: number
    startX: number
    startY: number
    dx: number
    dy: number
    active: boolean
  } | null>(null)
  const [dragOver, setDragOver] = useState<number | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  const dirty = isDirty(draft)
  const piles = draft[section].piles as AnyPile[]
  const pileIndex = Math.min(selected[section], Math.max(piles.length - 1, 0))
  const pile = piles[pileIndex]
  const info = SECTIONS.find((item) => item.id === section)!
  const src = (path: string) => draft.previews[path] ?? path

  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [dirty])

  useEffect(() => setConfirm(""), [section, pileIndex])

  const selectPile = (index: number) => setSelected((all) => ({ ...all, [section]: index }))

  /* ---------- piles ---------- */

  const addPile = () => {
    edit(section, (list) => {
      list.push(
        section === "photography"
          ? { label: { pt: "nova pilha", en: "" }, fourPerRow: false, photos: [] }
          : { label: { pt: "nova pilha", en: "" }, posters: [] },
      )
    })
    selectPile(piles.length)
  }

  const deletePile = () => {
    if (confirm !== "pile") return setConfirm("pile")
    edit(section, (list) => list.splice(pileIndex, 1))
    selectPile(Math.max(0, pileIndex - 1))
    setConfirm("")
  }

  const movePile = (to: number) => {
    edit(section, (list) => move(list, pileIndex, to))
    selectPile(Math.max(0, Math.min(to, piles.length - 1)))
  }

  /* ---------- items ---------- */

  const updateItem = (index: number, patch: Partial<PhotoEntry> | Partial<PosterEntry>) =>
    edit(section, (list) => Object.assign(itemsOf(list[pileIndex])[index], patch))

  const removeItem = (index: number) =>
    edit(section, (list) => itemsOf(list[pileIndex]).splice(index, 1))

  const moveItem = (from: number, to: number) =>
    edit(section, (list) => move(itemsOf(list[pileIndex]), from, to))

  const addFiles = async (files: FileList | File[]) => {
    const images = [...files].filter((file) => file.type.startsWith("image/") || /\.hei[cf]$/i.test(file.name))
    if (!images.length || !pile) return
    const target = pileIndex
    const targetSection = section
    setPreparing((count) => count + images.length)
    setStatus("")
    const errors: string[] = []
    const added: { entry: AnyItem; blob: Blob; url: string }[] = []
    for (const file of images) {
      try {
        const { blob, width, height, path } = await prepareImage(file)
        const entry: AnyItem =
          targetSection === "photography"
            ? { image: path, width, height, band: "", venue: "" }
            : { image: path, width, height, title: "", event: { pt: "", en: "" }, alt: "" }
        added.push({ entry, blob, url: URL.createObjectURL(blob) })
      } catch (error) {
        errors.push((error as Error).message)
      } finally {
        setPreparing((count) => count - 1)
      }
    }
    const current = draftStore.get()
    if (!current || !added.length) {
      if (errors.length) setStatus(errors.join(" · "))
      return
    }
    const content = structuredClone(current[targetSection])
    const targetPile = (content.piles as AnyPile[])[target]
    if (targetPile) itemsOf(targetPile).unshift(...added.map(({ entry }) => entry))
    const uploads = { ...current.uploads }
    const previews = { ...current.previews }
    for (const { entry, blob, url } of added) {
      uploads[entry.image] = blob
      previews[entry.image] = url
    }
    draftStore.set({ ...current, [targetSection]: content, uploads, previews })
    if (errors.length) setStatus(errors.join(" · "))
  }

  /* ---------- drag & drop ---------- */

  const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes("Files")

  const onPileDragOver = (event: DragEvent) => {
    if (!hasFiles(event)) return
    event.preventDefault()
    setFileOver(true)
  }

  const onPileDrop = (event: DragEvent) => {
    if (!hasFiles(event)) return
    event.preventDefault()
    setFileOver(false)
    void addFiles(event.dataTransfer.files)
  }

  // refs hold the live values: pointerup can arrive before React re-renders
  const dragRef = useRef<typeof drag>(null)
  const dragOverRef = useRef<number | null>(null)
  const updateDrag = (next: typeof drag, over: number | null) => {
    dragRef.current = next
    dragOverRef.current = over
    setDrag(next)
    setDragOver(over)
  }

  const onCardPointerDown = (index: number, event: ReactPointerEvent) => {
    // touch scrolls the page; on phones the ← → buttons reorder
    if (event.pointerType === "touch" || event.button !== 0) return
    if ((event.target as HTMLElement).closest("button")) return
    event.currentTarget.setPointerCapture(event.pointerId)
    updateDrag(
      { from: index, startX: event.clientX, startY: event.clientY, dx: 0, dy: 0, active: false },
      null,
    )
  }

  const onCardPointerMove = (event: ReactPointerEvent) => {
    const current = dragRef.current
    if (!current) return
    const dx = event.clientX - current.startX
    const dy = event.clientY - current.startY
    const active = current.active || Math.hypot(dx, dy) > 6
    const target = active
      ? document
          .elementsFromPoint(event.clientX, event.clientY)
          .map((element) => element.closest<HTMLElement>("[data-card-index]"))
          .find((card) => card && Number(card.dataset.cardIndex) !== current.from)
      : undefined
    updateDrag({ ...current, dx, dy, active }, target ? Number(target.dataset.cardIndex) : null)
  }

  const onCardPointerUp = (event: ReactPointerEvent) => {
    onCardPointerMove(event)
    const current = dragRef.current
    const over = dragOverRef.current
    if (current?.active && over !== null) moveItem(current.from, over)
    updateDrag(null, null)
  }

  /* ---------- publish ---------- */

  const doPublish = async () => {
    const current = draftStore.get()
    if (!current) return
    setBusy(true)
    const now = usedPaths(current)
    const removed = [...usedPaths(current.base)].filter(
      (path) => !now.has(path) && path.startsWith("/images/"),
    )
    const uploads = Object.fromEntries(Object.entries(current.uploads).filter(([path]) => now.has(path)))
    try {
      await publish(session, {
        photography: current.photography,
        design: current.design,
        uploads,
        removed,
        author: session.name || session.email,
        onProgress: setStatus,
      })
      const latest = draftStore.get() ?? current
      draftStore.set({
        ...latest,
        base: { photography: structuredClone(current.photography), design: structuredClone(current.design) },
        uploads: {},
      })
      setStatus("publicado! o site atualiza em uns 3 minutos.")
    } catch (error) {
      if (error instanceof SessionExpired) onExpired()
      else setStatus(`não deu pra publicar: ${(error as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  const resetAll = () => {
    if (confirm !== "reset") return setConfirm("reset")
    draftStore.set({
      ...draft,
      photography: structuredClone(draft.base.photography),
      design: structuredClone(draft.base.design),
    })
    setConfirm("")
    setStatus("alterações desfeitas")
  }

  /* ---------- render ---------- */

  const items = pile ? itemsOf(pile) : []

  return (
    <div className="ed-root">
      <header className="ed-head">
        <a
          className="ed-brand"
          href="/"
          onClick={(event) => {
            event.preventDefault()
            navigate("/")
          }}
        >
          sophia lino
        </a>
        <nav className="ed-tabs" aria-label="seções">
          {SECTIONS.map((item) => (
            <button
              type="button"
              key={item.id}
              className={item.id === section ? "is-active" : ""}
              onClick={() => setSection(item.id)}
            >
              {item.label}
            </button>
          ))}
        </nav>
        <div className="ed-who">
          <span>{session.email}</span>
          <button type="button" className="ed-btn" onClick={onSignOut}>
            [sair]
          </button>
        </div>
      </header>

      <div className="ed-scroll">
        <section className="ed-piles" aria-label="pilhas">
          {piles.map((item, index) => {
            const covers = itemsOf(item).slice(0, 3)
            return (
              <button
                type="button"
                key={index}
                className={`ed-pile ${index === pileIndex ? "is-active" : ""}`}
                onClick={() => selectPile(index)}
              >
                <span className="ed-pile-stack" aria-hidden="true">
                  {covers.length ? (
                    covers.map((cover, coverIndex) => (
                      <img key={cover.image + coverIndex} src={src(cover.image)} alt="" draggable="false" />
                    ))
                  ) : (
                    <span className="ed-pile-empty">vazia</span>
                  )}
                </span>
                <span className="ed-pile-label">{item.label.pt || "sem nome"}</span>
                <span className="ed-pile-count">
                  {itemsOf(item).length} {info.noun}
                </span>
              </button>
            )
          })}
          <button type="button" className="ed-pile ed-pile--new" onClick={addPile}>
            <span className="ed-pile-stack" aria-hidden="true">
              <span className="ed-pile-empty">+</span>
            </span>
            <span className="ed-pile-label">nova pilha</span>
          </button>
        </section>

        {pile ? (
          <section
            className={`ed-pile-editor ${fileOver ? "is-file-over" : ""}`}
            onDragOver={onPileDragOver}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node)) setFileOver(false)
            }}
            onDrop={onPileDrop}
          >
            <div className="ed-pile-settings">
              <label className="ed-field ed-field--title">
                <span>nome da pilha</span>
                <input
                  value={pile.label.pt}
                  onChange={(event) =>
                    edit(section, (list) => {
                      list[pileIndex].label.pt = event.target.value
                    })
                  }
                />
              </label>
              <label className="ed-field">
                <span>em inglês</span>
                <input
                  value={pile.label.en}
                  placeholder={pile.label.pt}
                  onChange={(event) =>
                    edit(section, (list) => {
                      list[pileIndex].label.en = event.target.value
                    })
                  }
                />
              </label>
              {"fourPerRow" in pile && (
                <label className="ed-check">
                  <input
                    type="checkbox"
                    checked={pile.fourPerRow}
                    onChange={(event) =>
                      edit(section, (list) => {
                        ;(list[pileIndex] as PhotographyContent["piles"][number]).fourPerRow =
                          event.target.checked
                      })
                    }
                  />
                  <span>fotos maiores (4 por linha)</span>
                </label>
              )}
              <div className="ed-pile-actions">
                <button
                  type="button"
                  className="ed-btn"
                  onClick={() => movePile(pileIndex - 1)}
                  disabled={pileIndex === 0}
                  aria-label="mover pilha pra esquerda"
                >
                  [←]
                </button>
                <button
                  type="button"
                  className="ed-btn"
                  onClick={() => movePile(pileIndex + 1)}
                  disabled={pileIndex === piles.length - 1}
                  aria-label="mover pilha pra direita"
                >
                  [→]
                </button>
                <button type="button" className="ed-btn ed-btn--danger" onClick={deletePile}>
                  {confirm === "pile" ? "[certeza? apagar]" : "[apagar pilha]"}
                </button>
              </div>
            </div>

            <button type="button" className="ed-drop" onClick={() => fileInput.current?.click()}>
              <strong>{preparing ? `preparando ${preparing}…` : `+ adicionar ${info.noun}`}</strong>
              <span>arrasta os arquivos pra cá ou clica pra escolher</span>
            </button>
            <input
              ref={fileInput}
              type="file"
              accept="image/*,.heic,.heif"
              multiple
              hidden
              onChange={(event) => {
                if (event.target.files) void addFiles(event.target.files)
                event.target.value = ""
              }}
            />

            {items.length === 0 ? (
              <p className="ed-empty">pilha vazia: adiciona {info.noun} aí em cima.</p>
            ) : (
              <ol className={`ed-grid ed-grid--${section}`}>
                {items.map((item, index) => (
                  <li
                    key={item.image}
                    data-card-index={index}
                    className={`ed-card ${dragOver === index ? "is-drop-target" : ""} ${
                      drag?.active && drag.from === index ? "is-dragging" : ""
                    }`}
                    style={
                      drag?.active && drag.from === index
                        ? { transform: `translate(${drag.dx}px, ${drag.dy}px) rotate(-2deg)` }
                        : undefined
                    }
                  >
                    <div
                      className="ed-card-img"
                      title="arrasta pra mudar a ordem"
                      onPointerDown={(event) => onCardPointerDown(index, event)}
                      onPointerMove={onCardPointerMove}
                      onPointerUp={onCardPointerUp}
                      onPointerCancel={() => updateDrag(null, null)}
                    >
                      <img src={src(item.image)} alt="" draggable="false" loading="lazy" />
                      <span className="ed-card-num">{index + 1}</span>
                      {draft.uploads[item.image] && <span className="ed-card-new">nova</span>}
                      <button
                        type="button"
                        className="ed-card-remove"
                        onClick={() => removeItem(index)}
                        aria-label="remover"
                        title="remover"
                      >
                        ×
                      </button>
                    </div>
                    <div className="ed-card-move">
                      <button
                        type="button"
                        onClick={() => moveItem(index, index - 1)}
                        disabled={index === 0}
                        aria-label="mover pra trás"
                      >
                        ←
                      </button>
                      <span>arrasta pra mudar a ordem</span>
                      <button
                        type="button"
                        onClick={() => moveItem(index, index + 1)}
                        disabled={index === items.length - 1}
                        aria-label="mover pra frente"
                      >
                        →
                      </button>
                    </div>
                    {"band" in item ? (
                      <>
                        <Field
                          label="banda / artista"
                          value={item.band}
                          onChange={(band) => updateItem(index, { band })}
                        />
                        <Field
                          label="local / festival"
                          value={item.venue}
                          onChange={(venue) => updateItem(index, { venue })}
                        />
                      </>
                    ) : (
                      <>
                        <Field
                          label="título"
                          value={item.title}
                          onChange={(title) => updateItem(index, { title })}
                        />
                        <Field
                          label="evento / local"
                          value={item.event.pt}
                          onChange={(pt) => updateItem(index, { event: { ...item.event, pt } })}
                        />
                        <Field
                          label="em inglês"
                          value={item.event.en}
                          placeholder={item.event.pt}
                          onChange={(en) => updateItem(index, { event: { ...item.event, en } })}
                        />
                        <Field
                          label="descrição (pra leitor de tela)"
                          value={item.alt}
                          onChange={(alt) => updateItem(index, { alt })}
                        />
                      </>
                    )}
                  </li>
                ))}
              </ol>
            )}
            {fileOver && <div className="ed-file-over">solta pra adicionar em “{pile.label.pt}”</div>}
          </section>
        ) : (
          <p className="ed-empty">nenhuma pilha ainda: cria uma no “+”.</p>
        )}
      </div>

      <footer className="ed-bar">
        <p className="ed-status" role="status">
          {status || (dirty ? "alterações não publicadas" : "tudo publicado")}
        </p>
        <div className="ed-bar-actions">
          <button type="button" className="ed-btn" onClick={resetAll} disabled={!dirty || busy}>
            {confirm === "reset" ? "[certeza? desfazer]" : "[desfazer tudo]"}
          </button>
          <a
            className="ed-btn"
            href={info.href}
            onClick={(event) => {
              event.preventDefault()
              navigate(info.href)
            }}
          >
            [ver no site]
          </a>
          <button
            type="button"
            className="ed-btn ed-btn--primary"
            onClick={doPublish}
            disabled={!dirty || busy || preparing > 0}
          >
            {busy ? "publicando…" : "publicar"}
          </button>
        </div>
      </footer>
    </div>
  )
}

function Field({
  label,
  value,
  placeholder,
  onChange,
}: {
  label: string
  value: string
  placeholder?: string
  onChange: (value: string) => void
}) {
  return (
    <label className="ed-field">
      <span>{label}</span>
      <input value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
    </label>
  )
}
