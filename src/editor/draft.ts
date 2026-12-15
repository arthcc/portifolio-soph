/**
 * The edit mode's unpublished changes. Kept outside React so the public pages
 * (always loaded) can show the draft while the editor itself stays lazy-loaded.
 */
import { useSyncExternalStore } from "react"
import type { DesignContent, PhotographyContent } from "../content"

export type Draft = {
  /** what is published (last loaded from GitHub or last publish) */
  base: { photography: PhotographyContent; design: DesignContent }
  photography: PhotographyContent
  design: DesignContent
  /** new images not yet published, by path (/images/uploads/…) */
  uploads: Record<string, Blob>
  /** object URLs to show new images before the site is rebuilt */
  previews: Record<string, string>
}

let current: Draft | null = null
const listeners = new Set<() => void>()

export const draftStore = {
  get: () => current,
  set(next: Draft | null) {
    current = next
    for (const listener of listeners) listener()
  },
  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
}

export const useDraft = () => useSyncExternalStore(draftStore.subscribe, draftStore.get)

export const isDirty = (draft: Draft | null) =>
  Boolean(
    draft &&
      (JSON.stringify(draft.photography) !== JSON.stringify(draft.base.photography) ||
        JSON.stringify(draft.design) !== JSON.stringify(draft.base.design)),
  )
