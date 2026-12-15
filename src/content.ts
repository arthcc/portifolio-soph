/**
 * Photo and poster piles. The data lives in content/fotografia.json and
 * content/design.json, which the edit mode (/admin) rewrites and publishes.
 * This module holds their shape and turns them into what the pages render.
 */
import photographyJson from "../content/fotografia.json"
import designJson from "../content/design.json"

export type Lang = "pt" | "en"
export type Localized = { pt: string; en: string }

/* ---------------- shape of the JSON files ---------------- */

type ImageFields = { image: string; width: number; height: number }

export type PhotoEntry = ImageFields & { band: string; venue: string }
export type PosterEntry = ImageFields & { title: string; event: Localized; alt: string }

export type PhotoPileEntry = { label: Localized; fourPerRow: boolean; photos: PhotoEntry[] }
export type PosterPileEntry = { label: Localized; posters: PosterEntry[] }

export type PhotographyContent = { piles: PhotoPileEntry[] }
export type DesignContent = { piles: PosterPileEntry[] }

export const publishedPhotography = photographyJson as PhotographyContent
export const publishedDesign = designJson as DesignContent

/* ---------------- what the pages render ---------------- */

export type GalleryItem = {
  id: string
  src: string
  alt: string
  band: string
  venue: string
  format: "landscape" | "portrait" | "square"
}

export type PhotoPile = {
  id: string
  label: Localized
  fourPerRow: boolean
  items: readonly GalleryItem[]
}

export type PosterItem = {
  id: string
  src: string
  alt: string
  title: string
  event: Localized
}

export type PosterPile = {
  id: string
  label: Localized
  posters: readonly PosterItem[]
}

/** Maps an image path to the URL to show (the edit mode previews unpublished uploads). */
export type ResolveSrc = (path: string) => string

const sameSrc: ResolveSrc = (path) => path

/** "/images/uploads/Show Foo 01.webp" -> "show-foo-01" */
export const slug = (value: string) =>
  value
    .replace(/^.*\//, "")
    .replace(/\.[^.]+$/, "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")

/** Ids stay unique even if two piles or files share a name. */
const uniqueIds = () => {
  const seen = new Map<string, number>()
  return (base: string) => {
    const count = seen.get(base) ?? 0
    seen.set(base, count + 1)
    return count ? `${base}-${count + 1}` : base
  }
}

const localized = (value: Partial<Localized> | undefined): Localized => ({
  pt: value?.pt ?? "",
  en: value?.en || value?.pt || "",
})

export const formatOf = ({ width, height }: { width: number; height: number }): GalleryItem["format"] => {
  if (!width || !height) return "landscape"
  const ratio = width / height
  return ratio > 1.15 ? "landscape" : ratio < 0.87 ? "portrait" : "square"
}

export function buildPhotoPiles(content: PhotographyContent, resolve: ResolveSrc = sameSrc): PhotoPile[] {
  const pileId = uniqueIds()
  return content.piles.map((pile) => {
    const id = uniqueIds()
    return {
      id: pileId(slug(pile.label.pt) || "pilha"),
      label: localized(pile.label),
      fourPerRow: pile.fourPerRow,
      items: pile.photos
        .filter((photo) => photo.image)
        .map((photo) => {
          const band = photo.band.trim()
          return {
            id: id(slug(photo.image)),
            src: resolve(photo.image),
            alt: band ? `${band}, por sophia lino` : "fotografia por sophia lino",
            band,
            venue: photo.venue.trim(),
            format: formatOf(photo),
          }
        }),
    }
  })
}

export function buildPosterPiles(content: DesignContent, resolve: ResolveSrc = sameSrc): PosterPile[] {
  const pileId = uniqueIds()
  return content.piles.map((pile) => {
    const id = uniqueIds()
    return {
      id: pileId(slug(pile.label.pt) || "pilha"),
      label: localized(pile.label),
      posters: pile.posters
        .filter((poster) => poster.image)
        .map((poster) => ({
          id: id(slug(poster.image)),
          src: resolve(poster.image),
          alt: poster.alt.trim() || poster.title.trim() || "cartaz por sophia lino",
          title: poster.title.trim(),
          event: localized(poster.event),
        })),
    }
  })
}
