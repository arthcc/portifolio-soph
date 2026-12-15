/**
 * In-app navigation without a page load, so the edit mode's draft (kept in
 * memory) survives going between /admin and the site pages.
 */
export const ROUTE_CHANGE = "routechange"

export function navigate(url: string) {
  history.pushState(null, "", url)
  window.dispatchEvent(new Event(ROUTE_CHANGE))
}
