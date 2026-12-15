import { lazy, Suspense, useEffect, useMemo, useState, type MouseEvent } from "react"
import { AboutPage } from "./components/AboutPage"
import { CommunicationPage } from "./components/CommunicationPage"
import { ContactPage } from "./components/ContactPage"
import { DesignPage } from "./components/DesignPage"
import { HomeCanvas } from "./components/HomeCanvas"
import { PhotographyGallery } from "./components/PhotographyGallery"
import { TopNavigation } from "./components/TopNavigation"
import { portfolioContent, t, type Lang } from "./portfolioContent"
import {
  buildPhotoPiles,
  buildPosterPiles,
  publishedDesign,
  publishedPhotography,
} from "./content"
import { isDirty, useDraft } from "./editor/draft"
import { navigate, ROUTE_CHANGE } from "./navigate"

// Edit mode: only downloaded when someone opens /admin.
const EditorPage = lazy(() => import("./editor/EditorPage"))

const publishedPhotoPiles = buildPhotoPiles(publishedPhotography)
const publishedPosterPiles = buildPosterPiles(publishedDesign)

type Route = "home" | "gallery" | "communication" | "design" | "contact" | "about" | "editor"

const ROUTES: Record<string, Route> = {
  "#/fotografia": "gallery",
  "#/comunicacao": "communication",
  "#/design": "design",
  "#/contato": "contact",
  "#/sobre": "about",
}

const HREFS = Object.fromEntries(
  Object.entries(ROUTES).map(([href, route]) => [route, href]),
) as Partial<Record<Route, string>>

const getRoute = (): Route =>
  /^\/admin\/?$/.test(window.location.pathname) ? "editor" : (ROUTES[window.location.hash] ?? "home")

const LANG_KEY = "sophia-lino-lang"
const getInitialLang = (): Lang => {
  try {
    const saved = localStorage.getItem(LANG_KEY)
    if (saved === "pt" || saved === "en") return saved
  } catch {
    /* storage unavailable */
  }
  return navigator.language?.toLowerCase().startsWith("pt") ? "pt" : "en"
}

export default function App() {
  const {
    brand,
    navigation,
    ui,
    home,
    photography,
    communication,
    contact,
    about,
  } = portfolioContent
  const [route, setRoute] = useState(getRoute)
  const [lang, setLang] = useState<Lang>(getInitialLang)
  const [designLeaving, setDesignLeaving] = useState(false)
  const draft = useDraft()
  // While editing, the pages show the draft (with unpublished uploads).
  const photoPiles = useMemo(() => {
    if (!draft) return publishedPhotoPiles
    return buildPhotoPiles(draft.photography, (path) => draft.previews[path] ?? path)
  }, [draft])
  const posterPiles = useMemo(() => {
    if (!draft) return publishedPosterPiles
    return buildPosterPiles(draft.design, (path) => draft.previews[path] ?? path)
  }, [draft])
  const cableLabels = useMemo(
    () => ({
      reset: t(ui.cables.reset, lang),
      sound: t(ui.cables.sound, lang),
      soundOn: t(ui.cables.soundOn, lang),
      soundOff: t(ui.cables.soundOff, lang),
      hint: t(ui.cables.hint, lang),
    }),
    [ui, lang],
  )

  useEffect(() => {
    const updateRoute = () => setRoute(getRoute())
    const events = ["hashchange", "popstate", ROUTE_CHANGE]
    for (const name of events) window.addEventListener(name, updateRoute)
    return () => {
      for (const name of events) window.removeEventListener(name, updateRoute)
    }
  }, [])

  useEffect(() => {
    document.documentElement.lang = lang === "pt" ? "pt-BR" : "en"
    try {
      localStorage.setItem(LANG_KEY, lang)
    } catch {
      /* storage unavailable */
    }
  }, [lang])

  const handleNavigate = (
    href: string,
    event: MouseEvent<HTMLAnchorElement>,
  ) => {
    if (route !== "design" || href === "#/design" || !href.startsWith("#"))
      return

    event.preventDefault()
    setDesignLeaving(true)
    window.setTimeout(() => {
      window.location.hash = href.slice(1)
      setDesignLeaving(false)
    }, 260)
  }

  if (route === "editor") {
    return (
      <Suspense fallback={null}>
        <EditorPage />
      </Suspense>
    )
  }

  const shellClass = route === "home" ? "landing-shell" : `${route}-shell page-shell`

  return (
    <main className={shellClass}>
      {isDirty(draft) && (
        <a
          className="draft-badge"
          href="/admin"
          onClick={(event) => {
            event.preventDefault()
            navigate("/admin")
          }}
        >
          rascunho, ainda não publicado · <u>voltar a editar</u>
        </a>
      )}
      <TopNavigation
        lang={lang}
        onLangChange={setLang}
        brand={brand.name}
        homeHref={brand.homeHref}
        items={navigation}
        menuLabels={{ open: ui.menuOpen, close: ui.menuClose }}
        activeHref={HREFS[route]}
        onNavigate={handleNavigate}
      />
      {route === "gallery" ? (
        <PhotographyGallery
          lang={lang}
          label={photography.label}
          piles={photoPiles}
          backLabel={ui.back}
        />
      ) : route === "communication" ? (
        <CommunicationPage lang={lang} {...communication} />
      ) : route === "design" ? (
        <DesignPage
          lang={lang}
          piles={posterPiles}
          backLabel={ui.back}
          reshuffleLabel={ui.reshuffle}
          leaving={designLeaving}
        />
      ) : route === "contact" ? (
        <ContactPage lang={lang} {...contact} />
      ) : route === "about" ? (
        <AboutPage lang={lang} {...about} />
      ) : (
        <HomeCanvas
          doodle={home.doodle}
          doodleAlt={home.doodleAlt}
          labels={cableLabels}
        />
      )}
    </main>
  )
}
