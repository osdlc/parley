/** The page's stylesheet: base styles here, each feature's own beside its markup and script. */
import { ANNO_CSS } from './annotations.ts'
import { BLOCK_CSS, DIFF_CSS, FIGURE_CSS, NUMBERS_CSS } from './block-styles.ts'
import { THREAD_VIEW_CSS } from './thread-view.ts'
import { THREAD_CSS, TOP_COMMENT_CSS, DETAILS_CSS } from './comments.ts'
import { DETAIL_CSS } from './detail.ts'
import { EXPORT_CSS } from './export-sheet.ts'
import { NAME_CSS } from './identity.ts'
import { SHARE_CSS } from './lan-share.ts'
import { FINISH_CSS } from './finish.ts'
import { LIGHTBOX_CSS } from './lightbox.ts'
import { ORIENTATION_CSS } from './orientation.ts'
import { PALETTE_CSS } from './palette.ts'
import { ASK_CSS, QBAR_CSS, QUESTION_CSS } from './questions.ts'
import { NOTICE_CSS } from './status.ts'
import { STORYBOOK_CSS } from './storybook.ts'
import { THEME_CSS } from './tokens.ts'
import { CHROME_CSS } from './chrome.ts'
import { MARKS_CSS } from './marks.ts'
import { ROOM_MQ } from './navigation.ts'
import { minifyCss } from './minify.ts'
import { BUTTONS_CSS, ICONS_CSS } from './icons.ts'
import { KEEP_CSS } from './keep.ts'
import { SHEET_CSS } from './sheet.ts'
import { UNREAD_CSS } from './unread.ts'
import { VIEWER_CSS } from './viewer.ts'
import { RECT_CSS } from './rects.ts'

/** Base elements; the tokens are `THEME_CSS`. */
export const BASE_CSS = `\
* { box-sizing: border-box; }
[hidden] { display: none !important; }
html, body { margin: 0; }
html { height: 100%; }
body { background: var(--bg); color: var(--fg); font: 14px/1.55 var(--sans); -webkit-font-smoothing: antialiased; height: 100%; display: flex; flex-direction: column; overflow: hidden; }
h1, h2, h3, h4 { margin: 0; line-height: 1.25; letter-spacing: -.01em; }
h1 { font-size: 19px; font-weight: 600; } h2 { font-size: 16px; font-weight: 600; } h3 { font-size: 13px; font-weight: 600; }
h4, h3.sub { font-size: 11px; color: var(--muted); font-weight: 600; text-transform: uppercase; letter-spacing: .06em; }
p { margin: 0 0 .6em; } ul { margin: 0 0 .6em; padding-left: 1.2em; }
/* Long inline code with no spaces breaks where it must; a listing in pre keeps its lines. */
code { font: 13px var(--mono); background: var(--code-bg); padding: 1px 5px; border-radius: 5px; overflow-wrap: break-word; -webkit-box-decoration-break: clone; box-decoration-break: clone; }
/* A table in prose: it scrolls inside its own box when the column is narrow. Relative, so its
   screen-reader words scroll with it instead of widening the page. */
.tbl { overflow-x: auto; margin: 8px 0; position: relative; }
.tbl table { border-collapse: collapse; font-size: 13px; min-width: 100%; }
.tbl th, .tbl td { text-align: left; padding: 5px 10px; border-bottom: 1px solid var(--line); vertical-align: top; }
.tbl th { font-size: 11px; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); font-weight: 600; border-bottom-color: var(--line-strong); }
.tbl .al-c { text-align: center; }
.tbl .al-r { text-align: right; }
pre { margin: 0; }
a { color: var(--accent); text-decoration: none; } a:hover { text-decoration: underline; }
.muted { color: var(--muted); }
button, select, textarea { font: inherit; color: var(--fg); }
/* Controls. Primary is filled, one to a surface; quiet has an edge; bare (.bar-btn, .show-in, .x-btn) has
   none, for heads and toolbars. 28px high, 32px in a foot. A pill is for the bar and for filters. */
button.quiet, button.primary, .bar-btn, .show-in, .x-btn { flex: none; display: inline-flex; align-items: center; justify-content: center; gap: 5px; min-width: 28px; height: 28px; padding: 0 10px; border: 1px solid var(--line-strong); border-radius: 8px; background: var(--pane); cursor: pointer; font-size: 13px; white-space: nowrap; }
select.quiet { padding: 5px 10px; border: 1px solid var(--line-strong); border-radius: 8px; background: var(--pane); cursor: pointer; font-size: 13px; }
button.primary { background: var(--accent-fill); color: #fff; border-color: transparent; font-weight: 600; }
.bar-btn, .show-in, .x-btn { padding: 0 7px; border-color: transparent; background: none; color: var(--muted); font-size: 12px; }
:is(button.quiet, .bar-btn, .show-in, .x-btn):hover, .bar-btn[aria-expanded="true"] { background: var(--code-bg); }
:is(.bar-btn, .x-btn):hover, .bar-btn[aria-expanded="true"] { color: var(--fg); }
:is(.form-row, .q-foot, .q-finish, .chat-form) > button { min-width: 32px; height: 32px; }
/* An icon alone is round. */
:root:not([data-buttons]) :is(button.quiet, button.primary, .bar-btn, .show-in, .x-btn):has(> .ic + .w:last-child) { padding: 0; border-radius: 50%; aspect-ratio: 1; }
select.quiet { appearance: none; -webkit-appearance: none; padding-right: 22px; background-image: linear-gradient(45deg, transparent 50%, var(--muted) 50%), linear-gradient(135deg, var(--muted) 50%, transparent 50%); background-position: calc(100% - 12px) 55%, calc(100% - 8px) 55%; background-size: 4px 4px; background-repeat: no-repeat; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
.node-btn { all: unset; cursor: pointer; font: inherit; color: inherit; border-radius: 4px; }
.node-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

.grow { flex: 1; }
/* A live region's wrapper, so its parent lays out its contents as if it were not there. */
.slot { display: contents; }
`

/** The appearance switch and the save-state pill. */
export const CONTROLS_CSS = `\
.segmented { display: inline-flex; padding: 2px; border-radius: 8px; background: var(--code-bg); border: 1px solid var(--line); }
.segmented button { padding: 3px 10px; border: 0; border-radius: 6px; background: transparent; color: var(--muted); font-size: 12px; cursor: pointer; }
.segmented button[aria-checked="true"] { background: var(--pane); color: var(--fg); box-shadow: 0 1px 2px rgba(0,0,0,.12); }
.pill { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pill::before { content: ''; flex: none; width: 7px; height: 7px; border-radius: 50%; background: var(--ok); }
/* Saved in this browser: a diamond, not the server's dot, so colour is not the only difference. */
.pill.local { color: var(--warn-text); }
.pill.local::before { width: 6px; height: 6px; border-radius: 1px; transform: rotate(45deg); background: var(--warn); }
.pill.lost, .pill.broken { color: var(--danger-text); font-weight: 600; }
.pill.lost::before, .pill.broken::before { background: var(--danger); }
/* A static page sends nothing: Export is how the answers reach the agent. */
body:not(.static) .if-static, body.static .if-served { display: none; }
body.static #send-all, body.static [data-send-comment], body.static [data-send-question], body.static button[value="draft"] { display: none !important; }
body.static .split-btn button { background: var(--accent-fill); color: #fff; border-color: transparent; }

`

/** The reading and its two panes, floating or as columns, their gutters and the conversation tabs. */
export const PANES_CSS = /* @__PURE__ */ (() => `\
/* Panes: contents, gutter, reading, gutter, conversation. A closed pane takes no column. The line
   down the right edge has the strip to the right of them. */
.split { flex: 1; min-height: 0; margin-right: var(--line-w); position: relative; display: grid; grid-template-columns: var(--c-nav, 0px) var(--c-gn, 0px) var(--c-mid, minmax(0, 1fr)) var(--c-gr, 0px) var(--c-right, 0px); }
.nav-pane { grid-column: 1; } [data-gutter="nav"] { grid-column: 2; } .center { grid-column: 3; } [data-gutter="right"] { grid-column: 4; } .conv { grid-column: 5; }
.split > * { grid-row: 1; }
/* Columns give way before the reading is under 320 px, whatever widths are stored. */
body:not(.floating) { --c-mid: minmax(320px, 1fr); }
body.nav-open:not(.floating) { --c-nav: minmax(0, var(--nav-w, 260px)); --c-gn: 6px; }
body.right-open:not(.floating) { --c-right: minmax(0, var(--right-w, 400px)); --c-gr: 6px; }
body:not(.nav-open) .nav-pane, body:not(.right-open) .conv, body:not(.nav-open) [data-gutter="nav"], body:not(.right-open) [data-gutter="right"], body.floating .gutter { display: none; }
.nav-pane, .conv { min-width: 0; min-height: 0; display: flex; flex-direction: column; background: var(--pane); }
.gutter { position: relative; cursor: col-resize; touch-action: none; }
.gutter::after { content: ''; position: absolute; top: 0; bottom: 0; left: 50%; width: 1px; background: var(--line-strong); }
.gutter:hover::after, .gutter:focus-visible::after { left: calc(50% - 1px); width: 3px; background: var(--accent); }
.gutter:focus-visible { outline: none; }
body.resizing { cursor: col-resize; user-select: none; }
/* Floating (the Islands style, and either style up to 1100 px): a pane is a card over the reading.
   The contents open under the thumb, whose place and the title's the card's head keeps clear. */
body.floating .nav-pane, body.floating .conv { position: fixed; grid-column: auto; box-shadow: var(--shadow), 0 0 0 1px var(--line); }
body.floating .nav-pane { z-index: 11; top: 8px; left: 8px; width: min(20rem, calc(100vw - 16px)); max-height: min(640px, calc(100vh - 16px)); padding-top: var(--clear); border-radius: 18px; transform-origin: 26px 26px; animation: card-in .2s var(--ease); }
body.floating .conv { z-index: 9; top: 62px; right: calc(var(--line-w) + 6px); bottom: 14px; width: min(var(--conv-w), calc(100vw - 80px)); border-radius: 16px; overflow: hidden; animation: fold-in .2s var(--ease); }
@keyframes card-in { from { opacity: 0; transform: scale(.4); } }
body.still .conv, body.still .left, body.still .island { animation: none; transition: none; }
/* Bars floats its panes under the bar. */
:root[data-style="bars"] body.floating .nav-pane { top: calc(var(--bar) + 8px); padding-top: 0; max-height: calc(100vh - var(--bar) - 16px); transform-origin: 18px 0; }
/* Wide enough, the reading moves aside for a floating conversation, and the status island with it. */
@media ${ROOM_MQ} {
  body.floating.right-open .left { padding-right: var(--conv-room); }
  body.floating.right-open .banners { padding-right: calc(var(--conv-room) - 36px); }
  :root:not([data-style="bars"]) body.floating.right-open .island { left: calc(50% - var(--conv-w) / 2 - 11px); }
}
/* Too narrow for that: Show in page drops the conversation to the lower half, and the place shows above it. */
@media not all and ${ROOM_MQ} {
  :root body.floating.peek.right-open .conv { top: 56vh; transition: top .22s var(--ease); animation: none; }
  body.floating.peek .conv-head { cursor: pointer; }
  body.floating.peek .left { scroll-padding-bottom: 44vh; padding-bottom: 70vh; }
}
.conv-head { flex: none; display: flex; align-items: center; padding-right: 8px; border-bottom: 1px solid var(--line); }
.nav { flex: 1; overflow: auto; padding: 0 8px 12px; font-size: 13px; }
.nav-top { flex: none; margin: 0; padding: 12px 8px 6px 16px; }
.nav-foot { padding: 8px 12px; border-top: 1px solid var(--line); }
.nav-foot:empty { display: none; }
.nav-block { display: flex; align-items: center; gap: 6px; width: 100%; margin: 8px 0 2px; padding: 3px 8px; border: 0; border-radius: var(--radius-sm); background: none; color: var(--fg); font: 600 13px var(--sans); text-align: left; cursor: pointer; }
.nav-block::before, .nav-fold::before { content: ''; flex: none; width: 5px; height: 5px; border: solid var(--muted); border-width: 0 1.5px 1.5px 0; transform: rotate(45deg); margin: 0 3px 2px 1px; transition: transform .12s; }
.nav-block[aria-expanded="false"]::before, .nav-fold[aria-expanded="false"]::before { transform: rotate(-45deg); margin: 0 3px 0 0; }
.nav-block:hover, .nav-fold:hover { background: var(--code-bg); }
.nav-block[aria-expanded="false"] + .nav-kids, .nav-row:has(> [aria-expanded="false"]) + .nav-kids { display: none; }
.nav-kids { padding-left: 14px; }
.nav-row { display: flex; align-items: center; margin-top: 6px; }
.nav-row > .nav-item { flex: 1; min-width: 0; padding-left: 2px; }
.nav-fold { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 24px; padding: 0 0 0 4px; border: 0; border-radius: var(--radius-sm); background: none; cursor: pointer; }
.nav-head { font-weight: 600; }
.nav-head.lvl-1 { font-size: 14px; }
.nav-item { display: flex; gap: 8px; align-items: baseline; padding: 4px 8px; border-radius: var(--radius-sm); color: var(--fg); text-decoration: none; }
.nav-item:hover { background: var(--code-bg); text-decoration: none; }
.nav-n { font: 600 11px/1 var(--sans); min-width: 16px; height: 16px; padding: 0 4px; border-radius: 999px; background: var(--badge); color: var(--pane); display: inline-flex; align-items: center; justify-content: center; flex: none; }
.nav-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; }
/* Row counts: a mark, then the number; the mark says what is counted, the name says it in words. */
.nav-c { flex: none; font: 600 11px/1 var(--sans); min-width: 18px; height: 18px; padding: 0 6px 0 5px; border-radius: 999px; background: var(--accent-soft); color: var(--accent); display: inline-flex; align-items: center; justify-content: center; gap: 3px; }
.nav-c::before { content: ''; width: 7px; height: 7px; border-radius: 2px 2px 2px 0; background: currentColor; }
.nav-q { flex: none; font: 600 11px/1 var(--sans); min-width: 18px; height: 18px; padding: 0 6px 0 4px; border-radius: 999px; background: var(--danger-soft); color: var(--danger-text); display: inline-flex; align-items: center; justify-content: center; gap: 3px; }
/* The open-question mark: a ? in a ring, red like an open segment of the question meter. */
.nav-q::before { content: '?'; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; width: 12px; height: 12px; border: 1.5px solid currentColor; border-radius: 50%; font: 700 8px/1 var(--sans); }
/* A blocking or high-priority question under the row adds a ! after the count; the row's name says it in words. */
.nav-q.pri-high::after { content: '!' / ''; font-weight: 800; }
.nav-block > .nav-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nav-block > .nav-q, .nav-block > .nav-c { font-weight: 600; }
/* A section heading in the reading */
.sec-head { margin: 8px 0 0; font-weight: 650; letter-spacing: -.01em; line-height: 1.25; }
/* Levels differ in more than size: a rule under level 1, small capitals for level 3. */
.sec-head.lvl-1 { font-size: 22px; font-weight: 700; margin-top: 20px; padding-bottom: 6px; border-bottom: 1px solid var(--line-strong); }
.sec-head.lvl-2 { font-size: 16px; font-weight: 600; margin-top: 14px; }
.sec-head.lvl-3 { font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); }
/* The reading. The line stands in for its scroll bar. It starts under the islands and fades out
   behind them; its long foot lets the last lines scroll up to the middle of the screen. */
.center { min-width: 0; min-height: 0; display: flex; flex-direction: column; position: relative; }
.banners { display: grid; gap: 4px; padding: 0 20px; }
.banners:has(> :not([hidden])) { padding-block: 8px; }
.left { flex: 1; overflow: auto; padding: 36px 56px 30vh; container-type: inline-size; scrollbar-width: none; transition: padding-right .22s var(--ease); }
.left::-webkit-scrollbar { display: none; }
.left-inner { max-width: 860px; margin: 0 auto; }
:root:not([data-style="bars"]) .left { padding-top: calc(var(--clear) + 22px); scroll-padding-top: calc(var(--clear) + 8px); }
:root:not([data-style="bars"]) .center::before { content: ''; position: absolute; z-index: 4; inset: 0 0 auto; height: 68px; background: linear-gradient(var(--bg) 30%, transparent); pointer-events: none; }
/* A banner sits under the islands, and the reading then starts right below it. */
:root:not([data-style="bars"]) .banners:has(> :not([hidden])) { position: relative; z-index: 5; padding-top: calc(var(--clear) + 8px); }
:root:not([data-style="bars"]) .banners:has(> :not([hidden])) + .left { padding-top: 24px; }
:root:not([data-style="bars"]) .center:has(.banners > :not([hidden]))::before { display: none; }
.doc-head { margin-bottom: 24px; }
.byline { margin: 0 0 4px; font-size: 12px; color: var(--muted); }
.doc-title { margin: 0 0 6px; font-size: 24px; font-weight: 650; line-height: 1.2; letter-spacing: -.015em; }
.summary { margin: 0; color: var(--muted); font-size: 14px; max-width: 70ch; }
/* The conversation: Threads, Questions, Agent chat */
.tabs { flex: 1; min-width: 0; display: flex; gap: 14px; padding: 0 14px; }
.tabs [role="tab"] { flex: none; display: inline-flex; align-items: center; gap: 5px; padding: 12px 0 10px; border: 0; border-bottom: 2px solid transparent; background: none; color: var(--muted); font-weight: 600; font-size: 13px; cursor: pointer; white-space: nowrap; }
.tabs [aria-selected="true"] { color: var(--fg); border-bottom-color: var(--accent); }
/* Icons and words together are wider than the pane, so the icon goes over the word. */
:root[data-buttons="both"] .tabs { gap: 10px; padding: 0 4px 0 12px; }
:root[data-buttons="both"] .tabs [role="tab"] { display: inline-grid; grid-auto-flow: column; gap: 2px 5px; padding: 7px 0 5px; }
:root[data-buttons="both"] .tabs .ic { grid-row: 1; }
:root[data-buttons="both"] .tabs .ic ~ * { grid-row: 2; }
.tab-n { font-weight: 500; font-size: 12px; color: var(--muted); }
.tab-n:empty { display: none; }
.panel { flex: 1; min-height: 0; display: flex; flex-direction: column; padding: 12px 14px 0; }
.panel > .pane { flex: 1; min-height: 0; overflow: auto; margin: 0 -14px; padding: 2px 14px 14px; }
.q-finish { flex: none; padding-bottom: 12px; }
.pane-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; }
.eyebrow { font-size: 11px; font-weight: 600; color: var(--muted); text-transform: uppercase; letter-spacing: .06em; }
.hint { font-size: 12px; color: var(--muted); }
@media (max-width: 760px) {
  /* One pane at a time, as wide as the screen. */
  body.floating .nav-pane { width: calc(100vw - 16px); max-height: calc(100vh - 16px); }
  body.floating .conv { top: calc(var(--clear) + 8px); left: 8px; right: 8px; bottom: 8px; width: auto; }
  :root[data-style="bars"] body.floating .conv { top: calc(var(--bar) + 6px); }
  .left { padding: 28px 18px 30vh; }
  .doc-title { font-size: 19px; }
  #verdict-note { display: none; }
}

`)()
/** Source links and wikilinks. */
export const SOURCES_CSS = `\
/* Source links */
.sources { display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: baseline; margin: 8px 0 4px; font: 12px var(--mono); }
.src-local, .src-abs, .src-path { min-width: 0; overflow-wrap: anywhere; }
.src-label { font: 600 11px var(--sans); color: var(--muted); text-transform: uppercase; letter-spacing: .06em; }
.src-local, .src-abs, .src-path { color: var(--fg); text-decoration: none; border-bottom: 1px dotted var(--muted); }
:is(.src-local, .src-abs):not(.src-on), :is(.src-local, .src-abs):not(.src-on):hover { border-bottom-color: transparent; cursor: text; text-decoration: none; }
:is(.src-local, .src-abs).src-on { cursor: pointer; }
:is(.src-local, .src-abs).src-on:hover { color: var(--accent); border-bottom-color: var(--accent); text-decoration: none; }
.root-form { display: inline-flex; gap: 4px; align-items: center; }
.root-form[hidden] { display: none; }
.root-msg { font: 12px var(--sans); color: var(--danger-text); }
.root-msg:empty { display: none; }
.root-form input { font: 12px var(--mono); width: 16em; padding: 3px 6px; border: 1px solid var(--line-strong); border-radius: var(--radius-sm); background: var(--pane); color: var(--fg); }
.src-gh, .src-view { font: 11px var(--sans); color: var(--accent); margin-left: 4px; }
/* A link inside running text is underlined: colour alone does not set it apart. */
:where(p, li, dd) > a:not([class]), a.file-link { text-decoration: underline; text-underline-offset: 2px; }
a.wikilink { color: var(--accent); text-decoration: none; border-bottom: 1px solid currentColor; }
a.wikilink.missing { color: inherit; border-bottom: 1px dotted var(--muted); cursor: default; }
.block > .sources { margin: -4px 0 10px; }
.excerpt { flex: 1 1 100%; font: 12px var(--mono); }
.excerpt > summary { cursor: pointer; color: var(--muted); font: 11px var(--sans); }
.ex-count { opacity: .8; }
.ex-code { margin: 6px 0 2px; max-height: 22em; overflow: auto; }
.ex-row { display: block; white-space: pre; }
.ex-ln { display: inline-block; min-width: 3ch; margin-right: 1.2ch; text-align: right; color: var(--muted); user-select: none; }
a.ln { color: inherit; } a.ex-ln { color: var(--muted); } a.ln:hover, a.ln:focus-visible { color: var(--accent); text-decoration: underline; }
.ex-more { font: 11px var(--sans); color: var(--muted); margin-top: 2px; }

`

/**
 * The selected item looks the same everywhere: one 2 px accent ring over the lightest fill. The
 * ring is an outline inside the edge, so a box that scrolls does not cut it and a coloured cell
 * does not cover it; the focus ring takes its place while the item has the focus. What a fill says
 * by its colour keeps it: a level's cell, a lane, a badge, a region, a tinted span. In a drawing
 * the shape takes the ring. An item's fold takes it only when nothing else in its block shows the item. A chart's mark is ringed in the
 * text colour, since its own may be the accent.
 */
export const SELECTED_CSS = `\
:is(#left, #nav) [data-node].on:not(svg *, :focus-visible), #lightbox [data-select].on:not(svg *, :focus-visible), #left .more.on.titled, #left .sql .seg.on { outline: 2px solid var(--accent); outline-offset: -2px; }
:is(#left, #nav) [data-node].on:not(.cell, .chip, .badge, .rg) { background-color: var(--sel-bg); }
#left .sql .seg.on, #left .badge.on { outline-offset: 1px; }
#left .block:has([data-node].on) > .mores > .more.on { outline: 0; }
#left .sec-head.on { outline-offset: 4px; border-radius: 1px; }
.diagram .fc-node.on .shape, .diagram .seq-msg.on .band { fill: var(--sel-bg); stroke: var(--accent); stroke-width: 2; }
.diagram [data-node]:focus-visible { outline: none; }
.diagram [data-node]:focus-visible :is(.shape, .band) { stroke: var(--accent); stroke-width: 3; }
`

/** Reduced motion. */
export const MOTION_CSS = `\
@media (prefers-reduced-motion: reduce) { * { scroll-behavior: auto !important; transition: none !important; } .msg.arrived { animation: none; } .pending-dots i { animation: none; opacity: .7; } }
`

/**
 * Print: the reading on light tokens (the dark blocks are screen only), with no bars, panes or
 * overlays. The sent threads and the answered questions follow the reading as one section.
 * With the file viewer open, print still shows the document; the viewer's own tab prints the file.
 */
export const PRINT_CSS = `\
@media print {
  body > :not(.split), .nav-pane, .gutter, .pins, .conv-head .x-btn, .center::before, .banners, .tabs, .conv .here, .filters, .composer-slot, .thread-head, .intro, .send-rule, .q-finish, #right > p, .node-questions, #docpane .node:not(:has(li.thread:not(.draft))), #docpane .node > p, .msg.pending, .q-thread:not(:has(.msg:not(.pending))), .show-in, .q-on, .reply-form, .chat-form, .thread.draft, .copy, .thread .foot, .q-foot, .question:not(.answered, .asked, .closed), .question .opt:not(:has(:checked)), .question textarea:placeholder-shown { display: none !important; }
  body { display: block; height: auto; overflow: visible; background: none; }
  .split { display: block; margin: 0; }
  .left { overflow: visible; padding: 0 !important; transition: none; }
  .left-inner { max-width: none; }
  .conv, .conv .panel[hidden] { display: block !important; position: static !important; width: auto !important; padding: 0; border-radius: 0; box-shadow: none !important; background: none; animation: none !important; }
  .conv:not(:has(li.thread:not(.draft), .question.answered, .question.asked, .question.closed)) { display: none !important; }
  .conv { break-before: page; }
  .conv::before { content: 'Conversation'; display: block; margin-bottom: 12px; font-size: 19px; font-weight: 650; }
  .panel > .pane { overflow: visible; margin: 0; padding: 0 0 12px; }
  #right .node:has(li.thread:not(.draft)) { display: block; }
  #right .node:not(:has(li.thread:not(.draft))) { display: none; }
  .question textarea { field-sizing: content; height: auto; overflow: visible; resize: none; }
  .thread, .question { break-inside: avoid; box-shadow: none; }
}
`

/** The parts in cascade order. */
const PARTS = [
  THEME_CSS,
  BASE_CSS,
  ICONS_CSS,
  SHEET_CSS,
  BUTTONS_CSS,
  QBAR_CSS,
  CONTROLS_CSS,
  ORIENTATION_CSS,
  PANES_CSS,
  CHROME_CSS,
  MARKS_CSS,
  BLOCK_CSS,
  FINISH_CSS,
  LIGHTBOX_CSS,
  FIGURE_CSS,
  DETAILS_CSS,
  DETAIL_CSS,
  DIFF_CSS,
  NUMBERS_CSS,
  THREAD_CSS,
  SOURCES_CSS,
  VIEWER_CSS,
  RECT_CSS,
  TOP_COMMENT_CSS,
  THREAD_VIEW_CSS,
  EXPORT_CSS,
  SHARE_CSS,
  NAME_CSS,
  PALETTE_CSS,
  ANNO_CSS,
  NOTICE_CSS,
  QUESTION_CSS,
  STORYBOOK_CSS,
  ASK_CSS,
  UNREAD_CSS,
  KEEP_CSS,
  SELECTED_CSS,
  MOTION_CSS,
  PRINT_CSS,
]

/** The built bundle bakes in the minified stylesheet; source runs minify it here. */
declare const __PARLEY_CSS__: string | undefined

export const CSS: string =
  typeof __PARLEY_CSS__ === 'string' ? __PARLEY_CSS__ : minifyCss(PARTS.join(''))
