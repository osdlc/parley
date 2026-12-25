/** Inline SVG icons the page chrome repeats. */

export const COMMENT_ICON =
  '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z" stroke-linejoin="round"/></svg>'
export const ICON_GEAR =
  '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="8" cy="8" r="2.2"/><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4"/></svg>'
export const ICON_SEARCH =
  '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5l3.5 3.5" stroke-linecap="round"/></svg>'
/** The one control that shows a thread's, a question's or an item's place in the reading. `of` is `<kind>:<id>` (`showInPage`). */
export const showBtn = (of: string, more = ''): string =>
  `<button type="button" class="show-in" data-show="${of}"${more}>Show in page</button>`
const stroke16 = (d: string) =>
  `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`
const row12 = (d: string) =>
  `<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`
export const ICON_CLOCK = row12('<circle cx="8" cy="8" r="6"/><path d="M8 4.5V8l2.5 1.5"/>')
export const ICON_PENCIL = row12('<path d="M3 13l1-3.5L10.5 3 13 5.5 6.5 12z"/>')
export const ICON_TALK = stroke16(
  '<path d="M2 2.8h8.2v5.6H6.2L4 10.2V8.4H2z"/><path d="M12.4 6h1.6v5.4h-1.4v1.8L10.4 11.4H7.6V10.4"/>',
)
export const ICON_SLIDERS = stroke16(
  '<path d="M2 5h6.5M12 5h2M2 11h2M7.5 11H14"/><circle cx="10.2" cy="5" r="1.7"/><circle cx="5.8" cy="11" r="1.7"/>',
)
