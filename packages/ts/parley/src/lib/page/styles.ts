/** The page's stylesheet: base styles here, each feature's own beside its markup and script. */
import { ANNO_CSS } from './annotations.ts'
import { BLOCK_CSS, DIFF_CSS, FIGURE_CSS, NUMBERS_CSS } from './block-styles.ts'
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
import { minifyCss } from './minify.ts'
import { KEEP_CSS } from './keep.ts'
import { UNREAD_CSS } from './unread.ts'
import { VIEWER_CSS } from './viewer.ts'
import { RECT_CSS } from './rects.ts'

/** Base elements and the header; the tokens are `THEME_CSS`. */
export const BASE_CSS = `\
* { box-sizing: border-box; }
[hidden] { display: none !important; }
html, body { margin: 0; }
html { height: 100%; }
body { background: var(--bg); color: var(--fg); font: 14px/1.55 var(--sans); -webkit-font-smoothing: antialiased; height: 100%; display: flex; flex-direction: column; overflow: hidden; }
h1, h2, h3, h4 { margin: 0; line-height: 1.25; letter-spacing: -.01em; }
h1 { font-size: 19px; font-weight: 600; } h2 { font-size: 15px; font-weight: 600; } h3 { font-size: 13px; font-weight: 600; }
h4, h3.sub { font-size: 11px; color: var(--muted); font-weight: 600; text-transform: uppercase; letter-spacing: .06em; }
p { margin: 0 0 .6em; } ul { margin: 0 0 .6em; padding-left: 1.2em; }
/* Long inline code with no spaces breaks where it must; a listing in pre keeps its lines. */
code { font: 12.5px var(--mono); background: var(--code-bg); padding: 1px 5px; border-radius: 5px; overflow-wrap: break-word; }
/* A table in prose: it scrolls inside its own box when the column is narrow. Relative, so its
   screen-reader words scroll with it instead of widening the page. */
.tbl { overflow-x: auto; margin: 8px 0; position: relative; }
.tbl table { border-collapse: collapse; font-size: 12.5px; min-width: 100%; }
.tbl th, .tbl td { text-align: left; padding: 5px 10px; border-bottom: 1px solid var(--line); vertical-align: top; }
.tbl th { font-size: 10.5px; text-transform: uppercase; letter-spacing: .05em; color: var(--muted); font-weight: 600; border-bottom-color: var(--line-strong); }
.tbl .al-c { text-align: center; }
.tbl .al-r { text-align: right; }
pre { margin: 0; }
a { color: var(--accent); text-decoration: none; } a:hover { text-decoration: underline; }
.muted { color: var(--muted); }
button, select, textarea { font: inherit; color: var(--fg); }
button.quiet, select.quiet, .comments button, .anno button, .top-tools button { padding: 5px 10px; border: 1px solid var(--line-strong); border-radius: var(--radius-sm); background: var(--pane); cursor: pointer; font-size: 13px; }
button.quiet:hover, .top-tools button:hover, .comments button:hover { background: var(--code-bg); }
button.primary { background: var(--accent-fill); color: #fff; border-color: transparent; }
select.quiet { appearance: none; -webkit-appearance: none; padding-right: 22px; background-image: linear-gradient(45deg, transparent 50%, var(--muted) 50%), linear-gradient(135deg, var(--muted) 50%, transparent 50%); background-position: calc(100% - 12px) 55%, calc(100% - 8px) 55%; background-size: 4px 4px; background-repeat: no-repeat; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
.node-btn { all: unset; cursor: pointer; font: inherit; color: inherit; border-radius: 4px; }
.node-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

/* Top bar: the panes' toggles, the title, the question meter and Finish review. When the bar is
   short of room, the title gives up four times its share, so the meter keeps 40 segments in view
   at 1440 px with wider system fonts too. The 3em floor keeps the title visible where the meter
   scrolls anyway; without it the title shrinks to nothing between about 760 and 1000 px. A larger
   floor pushes the meter's ? out of its pill at 761 px with wide fonts such as Verdana. */
.top { flex: none; display: flex; align-items: center; gap: 10px; min-height: 48px; padding: 6px 12px; border-bottom: 1px solid var(--line); background: var(--glass); backdrop-filter: saturate(180%) blur(18px); -webkit-backdrop-filter: saturate(180%) blur(18px); position: relative; z-index: 6; }
.top-title { flex: 0 4 auto; min-width: 3em; }
.top-title h1 { font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.top-tools { display: flex; gap: 8px; align-items: center; font-size: 13px; }
.grow { flex: 1; }
.bar-btn { flex: none; display: inline-flex; align-items: center; gap: 6px; padding: 5px 7px; border: 0; border-radius: var(--radius-sm); background: transparent; color: var(--muted); font-size: 12px; cursor: pointer; }
.bar-btn:hover, .bar-btn[aria-expanded="true"] { color: var(--fg); background: var(--code-bg); }
/* A live region's wrapper, so the bar lays out its contents as if it were not there. */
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

/** The three panes, their gutters, the conversation tabs, the status bar and the bottom tabs. */
export const PANES_CSS = `\
/* Panes: contents, gutter, reading, gutter, conversation. A closed pane takes no column. */
.split { flex: 1; min-height: 0; position: relative; display: grid; grid-template-columns: var(--c-nav, 0px) var(--c-gn, 0px) minmax(0, 1fr) var(--c-gr, 0px) var(--c-right, 0px); }
.nav-pane { grid-column: 1; } [data-gutter="nav"] { grid-column: 2; } .center { grid-column: 3; } [data-gutter="right"] { grid-column: 4; } .conv { grid-column: 5; }
.split > * { grid-row: 1; }
body.nav-open:not(.narrow) { --c-nav: var(--nav-w, 260px); --c-gn: 6px; }
body.right-open:not(.narrow) { --c-right: var(--right-w, 400px); --c-gr: 6px; }
body:not(.nav-open) .nav-pane, body:not(.right-open) .conv, body:not(.nav-open) [data-gutter="nav"], body:not(.right-open) [data-gutter="right"], body.narrow .gutter { display: none; }
.nav-pane, .conv { min-width: 0; min-height: 0; display: flex; flex-direction: column; background: var(--pane); }
.gutter { position: relative; cursor: col-resize; touch-action: none; }
.gutter::after { content: ''; position: absolute; top: 0; bottom: 0; left: 50%; width: 1px; background: var(--line-strong); }
.gutter:hover::after, .gutter:focus-visible::after { left: calc(50% - 1px); width: 3px; background: var(--accent); }
.gutter:focus-visible { outline: none; }
body.resizing { cursor: col-resize; user-select: none; }
/* Up to 1100 px a pane floats over the reading, one at a time. */
/* grid-column auto: an absolute grid child placed in a column would take that column's width. */
body.narrow .nav-pane, body.narrow .conv, body.nav-rail:not(.narrow) .nav-pane, body.right-rail:not(.narrow) .conv { position: absolute; top: 0; bottom: 0; z-index: 5; box-shadow: var(--shadow); grid-column: auto; }
body.narrow .nav-pane { left: 0; width: min(var(--nav-w, 260px), calc(100% - 40px)); }
body.narrow .conv { right: 0; width: min(max(var(--right-w, 400px), 380px), calc(100% - 40px)); }
/* Wide, a pane can be a rail: a 40 px strip that opens the pane over the reading. */
.rail { display: none; grid-area: 1 / 1; flex-direction: column; align-items: center; gap: 8px; padding: 10px 0; border: 0; border-inline: 1px solid var(--line); background: var(--pane); color: var(--muted); font-size: 12px; cursor: pointer; }
[data-rail="right"] { grid-column: 5; }
.rail:hover, .rail[aria-expanded="true"] { color: var(--fg); background: var(--code-bg); }
.rail-label { writing-mode: vertical-rl; font-weight: 600; }
.rail-n { min-width: 18px; padding: 0 5px; border-radius: 999px; background: var(--accent-soft); color: var(--accent); font: 600 11px/18px var(--sans); text-align: center; }
.rail-q { background: var(--danger-soft); color: var(--danger-text); }
body.nav-rail:not(.narrow) { --c-nav: 40px; --c-gn: 0px; }
body.right-rail:not(.narrow) { --c-right: 40px; --c-gr: 0px; }
body.nav-rail:not(.narrow) [data-rail="nav"], body.right-rail:not(.narrow) [data-rail="right"] { display: flex; }
body.nav-rail:not(.narrow) [data-gutter="nav"], body.right-rail:not(.narrow) [data-gutter="right"] { display: none; }
body.nav-rail:not(.narrow) .nav-pane { left: 40px; width: var(--nav-w, 260px); }
body.right-rail:not(.narrow) .conv { right: 40px; width: var(--right-w, 400px); }
/* The pin button: pressed is pinned. Rails are for a wide screen only. */
body.narrow .pin-btn { display: none; }
.conv-head { flex: none; display: flex; align-items: center; padding-right: 8px; border-bottom: 1px solid var(--line); }
.nav { flex: 1; overflow: auto; padding: 0 8px 12px; font-size: 13px; }
.nav-top { flex: none; margin: 0; padding: 12px 8px 6px 16px; }
.nav-top > .pin-btn { margin: -6px 0; }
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
.nav-head.lvl-1 { font-size: 13.5px; }
.nav-item { display: flex; gap: 8px; align-items: baseline; padding: 4px 8px; border-radius: var(--radius-sm); color: var(--fg); text-decoration: none; }
.nav-item:hover { background: var(--code-bg); text-decoration: none; }
.nav-item.on { background: var(--accent-soft); color: var(--accent); }
.nav-n { font: 600 10.5px/1 var(--sans); min-width: 16px; height: 16px; padding: 0 4px; border-radius: 999px; background: var(--badge); color: var(--pane); display: inline-flex; align-items: center; justify-content: center; flex: none; }
.nav-item.on .nav-n { background: var(--accent-fill); color: #fff; }
.nav-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; }
/* Row counts: a mark, then the number; the mark says what is counted, the name says it in words. */
.nav-c { flex: none; font: 600 11px/1 var(--sans); min-width: 18px; height: 18px; padding: 0 6px 0 5px; border-radius: 999px; background: var(--accent-soft); color: var(--accent); display: inline-flex; align-items: center; justify-content: center; gap: 3px; }
.nav-c::before { content: ''; width: 7px; height: 7px; border-radius: 2px 2px 2px 0; background: currentColor; }
.nav-item.on .nav-c { background: var(--accent-fill); color: #fff; }
.nav-q { flex: none; font: 600 11px/1 var(--sans); min-width: 18px; height: 18px; padding: 0 6px 0 4px; border-radius: 999px; background: var(--danger-soft); color: var(--danger-text); display: inline-flex; align-items: center; justify-content: center; gap: 3px; }
/* The open-question mark: a ? in a ring, red like an open segment of the question meter. */
.nav-q::before { content: '?'; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; width: 12px; height: 12px; border: 1.5px solid currentColor; border-radius: 50%; font: 700 8px/1 var(--sans); }
/* A blocking or high-priority question under the row adds a ! after the count; the row's name says it in words. */
.nav-q.pri-high::after { content: '!' / ''; font-weight: 800; }
/* On the selected row the counts are solid, as .nav-c is: --pane on --danger is over 4.5:1 in both themes. */
.nav-item.on .nav-q { background: var(--danger); color: var(--pane); }
.nav-block > .nav-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nav-block > .nav-q, .nav-block > .nav-c { font-weight: 600; }
/* A section heading in the reading */
.sec-head { margin: 8px 0 0; font-weight: 650; letter-spacing: -.01em; line-height: 1.25; }
/* Levels differ in more than size: a rule under level 1, small capitals for level 3. */
.sec-head.lvl-1 { font-size: 22px; font-weight: 700; margin-top: 20px; padding-bottom: 6px; border-bottom: 1px solid var(--line-strong); }
.sec-head.lvl-2 { font-size: 16.5px; font-weight: 600; margin-top: 14px; }
.sec-head.lvl-3 { font-size: 12.5px; font-weight: 600; text-transform: uppercase; letter-spacing: .06em; color: var(--muted); }
/* The reading */
.center { min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.banners { display: grid; gap: 4px; padding: 0 20px; }
.banners:has(> :not([hidden])) { padding-block: 8px; }
.left { flex: 1; overflow: auto; padding: 24px 32px; container-type: inline-size; }
.left-inner { max-width: 860px; margin: 0 auto; }
.doc-head { margin-bottom: 24px; }
.byline { margin: 0 0 4px; font-size: 12px; color: var(--muted); }
.doc-title { margin: 0 0 6px; font-size: 24px; font-weight: 650; line-height: 1.2; letter-spacing: -.015em; }
.summary { margin: 0; color: var(--muted); font-size: 15px; max-width: 70ch; }
/* The conversation: Threads, Questions, Chat */
.tabs { flex: 1; min-width: 0; display: flex; gap: 14px; padding: 0 14px; }
.tabs [role="tab"] { padding: 12px 0 10px; border: 0; border-bottom: 2px solid transparent; background: none; color: var(--muted); font-weight: 600; font-size: 13px; cursor: pointer; white-space: nowrap; }
.tabs [aria-selected="true"] { color: var(--fg); border-bottom-color: var(--accent); }
.tab-n { margin-left: 5px; font-weight: 500; font-size: 11.5px; color: var(--muted); }
.tab-n:empty { display: none; }
.panel { flex: 1; min-height: 0; display: flex; flex-direction: column; padding: 12px 14px 0; }
.panel > .pane { flex: 1; min-height: 0; overflow: auto; margin: 0 -14px; padding: 2px 14px 14px; }
.q-finish { flex: none; padding-bottom: 12px; }
.pane-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; }
.eyebrow { font-size: 11px; font-weight: 600; color: var(--muted); text-transform: uppercase; letter-spacing: .06em; }
.hint { font-size: 11.5px; color: var(--muted); }
/* Status bar: quiet, coloured only when something is wrong; Settings at its end. */
.status { flex: none; display: flex; align-items: center; gap: 12px; min-height: 30px; padding: 2px 12px; border-top: 1px solid var(--line); background: var(--bg); font-size: 12px; color: var(--muted); }
.status > * { flex: none; }
.status > .grow { flex: 1; }
.status .pill { flex: 0 1 auto; min-width: 0; }
.status button.quiet { padding: 1px 9px; font-size: 12px; border-radius: 999px; }
.keys kbd { font: 10.5px var(--mono); padding: 0 4px; margin: 0 1px; border: 1px solid var(--line-strong); border-radius: 4px; }
.tabbar { display: none; }
@media (max-width: 760px) {
  /* The bar is short enough to fit with large text: Finish, no Download (the Export sheet has one).
     If it still does not fit, it scrolls, and focus scrolls the control into view. */
  .top { gap: 6px; padding: 6px 8px; overflow-x: auto; scrollbar-width: thin; }
  #export-download { display: none; }
  .top-title { min-width: 0; }
  /* The short label, as the status bar does: the full text stays the button's name. */
  #finish { font-size: 0; }
  #finish::after { content: 'Finish'; content: 'Finish' / ''; font-size: 14px; }
  #export { border-radius: var(--radius-sm); }
  /* The question segments stay; the tally is on the Questions bottom tab. */
  .top [data-toggle], .qbar-tally, .status .keys, .status .listener, #verdict-note { display: none; }
  body.narrow .nav-pane, body.narrow .conv { width: 100%; box-shadow: none; }
  .left { padding: 16px; }
  .doc-title { font-size: 20px; }
  .status { gap: 8px; overflow-x: auto; scrollbar-width: none; }
  /* Short labels keep the status bar on one line; the full text stays the name and the tooltip. */
  .status [data-short][data-short] { font-size: 0; }
  /* The plain form first, for a browser without the alt-text form, which drops the whole line. */
  .status [data-short]::after { content: attr(data-short); content: attr(data-short) / ""; font-size: 12px; }
  .tabbar { flex: none; display: flex; border-top: 1px solid var(--line); background: var(--pane); padding-bottom: env(safe-area-inset-bottom, 0px); }
  .tabbar button { flex: 1; display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 6px 0; border: 0; background: none; color: var(--muted); font-size: 11px; cursor: pointer; position: relative; }
  .tabbar button[aria-pressed="true"] { color: var(--accent); }
  .tabbar .tab-n { position: absolute; top: 2px; left: calc(50% + 6px); margin: 0; padding: 0 5px; border-radius: 999px; background: var(--accent-fill); color: #fff; font-size: 10px; line-height: 15px; }
}

`
/** Source links and wikilinks. */
export const SOURCES_CSS = `\
/* Source links */
.sources { display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: baseline; margin: 8px 0 4px; font: 11.5px var(--mono); }
.src-label { font: 600 10.5px var(--sans); color: var(--muted); text-transform: uppercase; letter-spacing: .05em; }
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
.excerpt { flex: 1 1 100%; font: 11.5px var(--mono); }
.excerpt > summary { cursor: pointer; color: var(--muted); font: 11px var(--sans); }
.ex-count { opacity: .8; }
.ex-code { margin: 6px 0 2px; max-height: 22em; overflow: auto; }
.ex-row { display: block; white-space: pre; }
.ex-ln { display: inline-block; min-width: 3ch; margin-right: 1.2ch; text-align: right; color: var(--muted); user-select: none; }
a.ln { color: inherit; } a.ex-ln { color: var(--muted); } a.ln:hover, a.ln:focus-visible { color: var(--accent); text-decoration: underline; }
.ex-more { font: 11px var(--sans); color: var(--muted); margin-top: 2px; }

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
  body > :not(.split), .nav-pane, .gutter, .rail, .pin-btn, .banners, .tabs, .conv .here, .filters, .composer-slot, .intro, .send-rule, .q-finish, #right > p, .node-questions, #docpane .node:not(:has(li.thread:not(.draft))), #docpane .node > p, .msg.pending, .q-thread:not(:has(.msg:not(.pending))), .question .about, .reply-form, .chat-form, .thread.draft, .copy, .thread .remove, .thread .foot, .q-foot, .question:not(.answered, .asked, .closed), .question .opt:not(:has(:checked)), .question textarea:placeholder-shown { display: none !important; }
  body { display: block; height: auto; overflow: visible; background: none; }
  .split { display: block; }
  .left { overflow: visible; padding: 0; }
  .left-inner { max-width: none; }
  .conv, .conv .panel[hidden] { display: block !important; position: static !important; width: auto !important; padding: 0; box-shadow: none; background: none; }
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
  QBAR_CSS,
  CONTROLS_CSS,
  ORIENTATION_CSS,
  PANES_CSS,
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
  MOTION_CSS,
  PRINT_CSS,
]

/** The built bundle bakes in the minified stylesheet; source runs minify it here. */
declare const __PARLEY_CSS__: string | undefined

export const CSS: string =
  typeof __PARLEY_CSS__ === 'string' ? __PARLEY_CSS__ : minifyCss(PARTS.join(''))
