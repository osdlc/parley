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
  contents: '<path d="M3 4h10M3 8h10M3 12h6"/>',
  next: '<path d="M6 3.5L10.5 8 6 12.5"/>',
  chat: '<path d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z"/><path d="M5 6.5h6M5 8.5h4"/>',
  question:
    '<circle cx="8" cy="8" r="6"/><path d="M6.3 6.3a1.8 1.8 0 1 1 2.4 1.7c-.5.2-.7.5-.7 1v.4M8 11.4v.1"/>',
  send: '<path d="M2.5 8L13.5 2.5 11 13.5 8 9z"/><path d="M8 9l5.5-6.5"/>',
  check: '<path d="M3.5 8.5l3 3 6-7"/>',
  flag: '<path d="M3.5 14V2.5M3.5 3h8l-1.6 2.7 1.6 2.8h-8"/>',
  trash: '<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5"/>',
  copy: '<rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 3v-.5h-8v8H3"/>',
  undo: '<path d="M5.5 3L2.5 6l3 3M2.5 6h7a3.5 3.5 0 0 1 0 7H6"/>',
  code: '<path d="M5.5 4.5L2 8l3.5 3.5M10.5 4.5L14 8l-3.5 3.5"/>',
  person: '<circle cx="8" cy="5.5" r="2.6"/><path d="M3 13.5c.6-2.6 2.6-4 5-4s4.4 1.4 5 4"/>',
  share:
    '<circle cx="4" cy="8" r="1.7"/><circle cx="12" cy="4" r="1.7"/><circle cx="12" cy="12" r="1.7"/><path d="M5.5 7.2l5-2.4M5.5 8.8l5 2.4"/>',
  expand: '<path d="M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5L9 7M2.5 13.5L7 9"/>',
  plus: '<path d="M8 3.5v9M3.5 8h9"/>',
  minus: '<path d="M3.5 8h9"/>',
  fit: '<path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10"/>',
  region: '<rect x="2.5" y="2.5" width="11" height="11" rx="1.5" stroke-dasharray="2.2 1.8"/>',
  eye: '<path d="M1.5 8S4 3.8 8 3.8 14.5 8 14.5 8 12 12.2 8 12.2 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="1.9"/>',
  panel: '<rect x="2" y="3" width="12" height="10" rx="1.5"/><path d="M10 3v10"/>',
  pinned: '<rect x="2" y="3" width="12" height="10" rx="1.5"/><path d="M9 3v10M11 6h1M11 8.5h1"/>',
  rail: '<rect x="2" y="3" width="12" height="10" rx="1.5"/><path d="M11.5 3v10"/>',
  hover:
    '<rect x="2" y="3" width="12" height="10" rx="1.5" stroke-dasharray="2.2 1.8"/><path d="M7 6l4 2-1.8.7L8.5 10.5z"/>',
  offline: `<path d="M2 6.4a8.6 8.6 0 0 1 12 0M4.5 9a5 5 0 0 1 7 0M3 13.5L13 2.5"/><circle cx="8" cy="11.6" r="1.1" ${DOT}/>`,
  file: '<path d="M4 2.5h5l3 3v8H4zM9 2.5v3h3"/>',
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

/**
 * What a control shows: its icon, then its word. The Buttons setting picks which of the two is on
 * screen (`BUTTONS_CSS`); both are always in the page, so the word is the control's name in every
 * mode. A control also has a title, for the reader who sees only the icon. `setCtl` (STATE_JS)
 * changes the words from the script.
 */
export const ctl = (g: Glyph, word: string): string => `${icon(g)}<span class="w">${word}</span>`

/**
 * Icons is the default, so it is the mode with nothing on the root. A foot, a form or a sheet that
 * sends, deletes or gives the verdict has the class `say`: every button in it keeps its word in all
 * three, since an icon alone is for tools and navigation.
 * A number in a control's words shows in all three too.
 */
export const BUTTONS_CSS = `\
:root:not([data-buttons]) .ic ~ .w:not(.say *) { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
:root[data-buttons="labels"] .ic:has(~ .w) { display: none; }
:where(:has(> .ic ~ .w)) { position: relative; }
/* The room Show in page takes beside a row's words, which grows with the text. */
:root[data-buttons="labels"] { --show-w: 6.25rem; }
:root[data-buttons="both"] { --show-w: 7.5rem; }
/* An icon among words: a state's mark. */
:is(.state, .pending-text, .thread-open, .region-chip) .ic { width: 12px; height: 12px; margin-right: 4px; vertical-align: -1.5px; }
.ctl-n { font-weight: 600; font-variant-numeric: tabular-nums; }

`

/** The one close button: at the right of a surface's head. It closes or dismisses, and never deletes. */
export const closeBtn = (attrs = '', word = 'Close', title = 'Close (Esc)'): string =>
  `<button type="button" class="x-btn"${attrs && ` ${attrs}`} title="${title}">${ctl('close', word)}</button>`

/** The one control that shows a thread's, a question's or an item's place in the reading. `of` is `<kind>:<id>` (`showInPage`). */
export const showBtn = (of: string, more = ''): string =>
  `<button type="button" class="show-in" data-show="${of}" title="Show in page"${more}>${ctl('locate', 'Show in page')}</button>`
