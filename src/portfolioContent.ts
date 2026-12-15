/**
 * All site texts live here. Nothing on the published site lets visitors
 * upload or swap media.
 *
 * PHOTOS & POSTERS live in content/*.json and are edited on the site itself,
 * in the edit mode at /admin (see src/content.ts and src/editor/).
 *
 * Bilingual strings use `{ pt, en }`; read them with `t(value, lang)`.
 */
import type { Lang, Localized } from "./content"

export type {
  GalleryItem,
  Lang,
  Localized,
  PhotoPile,
  PosterItem,
  PosterPile,
} from "./content"

export const t = (value: Localized | string, lang: Lang) =>
  typeof value === "string" ? value : value[lang]

export type CommunicationItem = {
  id: string
  title: string
  meta: Localized
  href: string
}

export const portfolioContent = {
  brand: {
    name: "sophia lino",
    homeHref: "#",
  },
  navigation: [
    { label: { pt: "fotografia", en: "photography" }, href: "#/fotografia" },
    { label: { pt: "comunicação", en: "communication" }, href: "#/comunicacao" },
    { label: { pt: "design", en: "design" }, href: "#/design" },
    { label: { pt: "contato", en: "contact" }, href: "#/contato" },
    { label: { pt: "sobre mim", en: "about me" }, href: "#/sobre" },
  ],
  ui: {
    menuOpen: { pt: "menu", en: "menu" },
    menuClose: { pt: "fechar ×", en: "close ×" },
    back: { pt: "voltar", en: "back" },
    reshuffle: { pt: "embaralhar", en: "reshuffle" },
    cables: {
      reset: { pt: "voltar os cabos ao lugar", en: "put the cables back" },
      sound: { pt: "ligar ou desligar o som", en: "turn sound on or off" },
      soundOn: { pt: "som: on", en: "sound: on" },
      soundOff: { pt: "som: off", en: "sound: off" },
      hint: {
        pt: "arraste os cabos · clique duplo enrola",
        en: "drag the cables · double-click to coil",
      },
    },
  },

  /* ---------- home: doodle + tangle of P10 cables ---------- */
  home: {
    doodle: "/brand/doodle.png",
    doodleAlt: "rosto desenhado à mão com óculos redondos e cabelo bagunçado",
  },

  /* ---------- fotografia ---------- */
  photography: {
    label: { pt: "fotografia", en: "photography" },
  },

  /* ---------- comunicação ---------- */
  communication: {
    projectsHeading: { pt: "social media & conteúdo", en: "social media & content" },
    articlesHeading: { pt: "redação & entrevistas", en: "writing & interviews" },
    more: { label: { pt: "ver mais", en: "see more" }, href: "https://linktr.ee/sophialino" },
    projects: [
      {
        id: "repeteco",
        title: "revista repeteco",
        meta: { pt: "direção de arte / editorial", en: "art direction / editorial" },
        href: "https://www.instagram.com/revistarepeteco/",
      },
      {
        id: "interzine",
        title: "interzine brasil",
        meta: { pt: "gestão / cobertura", en: "management / coverage" },
        href: "https://www.instagram.com/interzinebrasil/",
      },
      {
        id: "estranhos-encontros",
        title: "estranhos encontros: são paulo independent film festival",
        meta: { pt: "comunicação / social media", en: "communication / social media" },
        href: "https://www.instagram.com/estranhosencontros/",
      },
    ] satisfies CommunicationItem[],
    articles: [
      {
        id: "mike-kinsella",
        title: "mike kinsella",
        meta: { pt: "entrevista / mad sound", en: "interview / mad sound" },
        href: "https://www.madsound.com.br/entrevista-mike-kinsella",
      },
      {
        id: "naoko-yamano",
        title: "naoko yamano (shonen knife)",
        meta: { pt: "entrevista / mad sound", en: "interview / mad sound" },
        href: "https://www.madsound.com.br/entrevista-shonen-knife",
      },
      {
        id: "pulp-buenos-aires",
        title: "pulp em buenos aires",
        meta: { pt: "cobertura / wikimetal", en: "coverage / wikimetal" },
        href: "https://www.wikimetal.com.br/pulp-se-apresenta-em-buenos-aires",
      },
    ] satisfies CommunicationItem[],
  },

  /* ---------- design ---------- */
  /* ---------- contato ---------- */
  contact: {
    heading: { pt: "credencial de imprensa", en: "press pass" },
    name: "sophia lino",
    role: {
      pt: "fotografia de show / design / comunicação",
      en: "concert photography / design / communication",
    },
    emailLabel: { pt: "e-mail", en: "e-mail" },
    email: "oi@sophialino.com",
    copy: { pt: "[copiar]", en: "[copy]" },
    copied: { pt: "[copiado]", en: "[copied]" },
    links: [
      { label: "linktree", href: "https://linktr.ee/sophialino" },
    ] as readonly { label: string; href: string }[],
  },

  /* ---------- sobre mim ---------- */
  about: {
    heading: { pt: "sobre mim", en: "about me" },
    portrait: "/brand/doodle.png",
    portraitAlt: {
      pt: "autorretrato desenhado à mão de sophia lino",
      en: "hand-drawn self-portrait of sophia lino",
    },
    bio: [
      {
        pt: "sophia lino fotografa shows, desenha cartazes e escreve sobre música na cena independente.",
        en: "sophia lino photographs gigs, designs posters and writes about music in the independent scene.",
      },
      {
        pt: "trabalha entre o palco, a pista e a redação: cobertura de festivais, flyers, zines, social media e entrevistas.",
        en: "she works between the stage, the pit and the newsroom: festival coverage, flyers, zines, social media and interviews.",
      },
    ] satisfies Localized[],
  },
} as const
