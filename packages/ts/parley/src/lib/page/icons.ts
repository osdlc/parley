/**
 * The page's icons: one set on a 16px grid with a 1.5px stroke. The page holds each drawing once
 * (`SPRITE_HTML`), and every use points at it, so an icon that repeats costs a few bytes. No text
 * character stands in for an icon.
 */
const DOT = 'fill="currentColor" stroke="none"'
const GLYPHS = {
  close: '<path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/>',
  back: '<path d="M10 3.5L5.5 8l4.5 4.5"/>',
  locate: `<circle cx="8" cy="8" r="4.2"/><circle cx="8" cy="8" r="1.1" ${DOT}/><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2"/>`,
  comment: '<path d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z"/>',
  talk: '<path d="M2 2.8h8.2v5.6H6.2L4 10.2V8.4H2z"/><path d="M12.4 6h1.6v5.4h-1.4v1.8L10.4 11.4H7.6V10.4"/>',
  search: '<circle cx="7" cy="7" r="4.3"/><path d="M10.2 10.2l3.3 3.3"/>',
  sliders:
    '<path d="M2 5h6.5M12 5h2M2 11h2M7.5 11H14"/><circle cx="10.2" cy="5" r="1.7"/><circle cx="5.8" cy="11" r="1.7"/>',
  gear: '<path d="M6.9 1.9h2.2l.4 1.6 1.2.6 1.5-.8 1.5 1.5-.8 1.5.6 1.2 1.6.4v2.2l-1.6.4-.6 1.2.8 1.5-1.5 1.5-1.5-.8-1.2.6-.4 1.6H6.9l-.4-1.6-1.2-.6-1.5.8-1.5-1.5.8-1.5-.6-1.2-1.6-.4V6.9l1.6-.4.6-1.2-.8-1.5 1.5-1.5 1.5.8 1.2-.6z"/><circle cx="8" cy="8" r="2.1"/>',
  download: '<path d="M8 2.5v8M4.8 7.5L8 10.7l3.2-3.2M3 13.5h10"/>',
  clock: '<circle cx="8" cy="8" r="6"/><path d="M8 4.5V8l2.5 1.5"/>',
  pencil: '<path d="M3 13l1-3.5L10.5 3 13 5.5 6.5 12z"/>',
} as const
export type Glyph = keyof typeof GLYPHS

/** Every drawing, once, at the end of the body: outside the regions an update replaces. */
export const SPRITE_HTML = /* @__PURE__ */ (() =>
  `<svg class="sprite" aria-hidden="true">${Object.entries(GLYPHS)
    .map(([name, d]) => `<symbol id="i-${name}" viewBox="0 0 16 16">${d}</symbol>`)
    .join('')}</svg>`)()

export const icon = (g: Glyph): string =>
  `<svg class="ic" aria-hidden="true"><use href="#i-${g}"/></svg>`

export const ICONS_CSS = `\
.sprite { display: none; }
/* Not a target: a press is on its button. */
.ic { flex: none; pointer-events: none; width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }

`

/** The one close button: at the right of a surface's head. It closes or dismisses, and never deletes. */
export const closeBtn = (attrs = '', name = 'Close', title = 'Close (Esc)'): string =>
  `<button type="button" class="x-btn"${attrs && ` ${attrs}`} title="${title}" aria-label="${name}">${icon('close')}</button>`

/** The one control that shows a thread's, a question's or an item's place in the reading. `of` is `<kind>:<id>` (`showInPage`). */
export const showBtn = (of: string, more = ''): string =>
  `<button type="button" class="show-in" data-show="${of}"${more}>Show in page</button>`
