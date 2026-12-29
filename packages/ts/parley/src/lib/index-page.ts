/**
 * The server's front page: every document in the folder as a card that says who it waits on and
 * how many agent replies are new, with filters by that state. Same tokens and settings as the page.
 */
import { join } from 'node:path'

import { versionLine } from './build-info.ts'
import { shortArg } from './cli-path.ts'
import { escapeHtml } from './doc.ts'
import { CORNER_JS, cornerHtml, FOLD_JS, SHARED_CSS } from './page/corner.ts'
import { SPRITE_HTML } from './page/icons.ts'
import { minifyCss, minifyJs } from './page/minify.ts'
import { STALE_SERVER } from './page/orientation.ts'
import { KEPT_JS, PREFS_JS, PREFS_JSON } from './page/preferences.ts'
import { SCALE_CSS, scaleCss } from './page/scale.ts'
import { CSS } from './page/styles.ts'
import type { Waits } from './waits.ts'
import { route } from './prose-kit.ts'

export interface IndexEntry {
  id: string
  title: string
  summary?: string | undefined
  /** Who the document waits on (`waitsOn`), or `unreadable` for a file that cannot be read. */
  on: Waits['on'] | 'unreadable'
  /** `waitsOn`'s phrase, or why the file cannot be read. */
  detail: string
  /** Agent replies the reviewer has not seen. */
  unread: number
  updated?: string | undefined
  created: string
}

/** The filters, in the order the rail lists them: the `show` query value, its label and the states it holds. */
const FILTERS = [
  ['you', 'Waiting for you', ['reviewer', 'unreadable']],
  ['agent', 'Waiting for the agent', ['agent']],
  ['finished', 'Finished', ['finished']],
] as const
export type Show = (typeof FILTERS)[number][0]

const STATE: Record<IndexEntry['on'], [string, string]> = {
  reviewer: ['Waiting for you', 'st-you'],
  agent: ['Waiting for the agent', 'st-agent'],
  finished: ['Finished', 'st-done'],
  unreadable: ['Cannot be read', 'st-bad'],
}
const RANK: Record<IndexEntry['on'], number> = { unreadable: 0, reviewer: 0, agent: 1, finished: 2 }

/**
 * The index's one script: the settings a review page keeps in this browser, on the root before the
 * first paint, then the same fold-out to change them. The build bakes in the minified text.
 */
declare const __PARLEY_INDEX_SCRIPT__: string | undefined
export const INDEX_SCRIPT: string =
  typeof __PARLEY_INDEX_SCRIPT__ === 'string'
    ? __PARLEY_INDEX_SCRIPT__
    : minifyJs(`(() => {
  const root = document.documentElement;
${KEPT_JS}  for (const p of ${PREFS_JSON}) { const kept = keptChoice(p); if (kept !== p.fallback) root.dataset[p.pref] = kept; }
  document.addEventListener('DOMContentLoaded', () => {
    const body = document.body;
    const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
    // The review page's parts ask about its sheets, its fields and its panes. The index has none.
    const overlayOpen = () => false, isTyping = () => false, placePanes = () => {};
    ${PREFS_JS}${FOLD_JS}${CORNER_JS}
  });
})()`)

const STYLES = `\
* { box-sizing: border-box; }
html, body { margin: 0; }
body { background: var(--bg); color: var(--fg); font: 13px/1.5 var(--sans); -webkit-font-smoothing: antialiased; min-height: 100vh; display: flex; flex-direction: column; }
a { color: inherit; text-decoration: none; }
button { font: inherit; color: inherit; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
/* Islands: the name and the settings over the page. Bars: one bar across the top, like a review page's. */
:root { --line-w: 8px; --bar: 48px; }
.top { display: flex; align-items: center; gap: 8px; min-height: 48px; padding: 6px 60px 6px 16px; font-size: 14px; }
.top .brand { font-weight: 600; } .top .sep { color: var(--muted); }
:root[data-style="bars"] .top { position: sticky; top: 0; z-index: 2; padding-right: 12px; border-bottom: 1px solid var(--line); background: var(--pane); }
:root[data-style="bars"] .corner-island { margin-left: auto; }
/* Its only tool here is the close button, which a mouse does not need. */
@media (hover: hover) { .corner-tools { display: none; } .corner-more { padding-bottom: 8px; } }
.corner-tools > button { margin-left: auto; }
.split { flex: 1; display: grid; grid-template-columns: 240px minmax(0, 1fr); }
.rail { padding: 14px 8px; background: var(--pane); border-right: 1px solid var(--line); }
.rail h2 { margin: 0 8px 6px; font-size: 11px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: var(--muted); }
.rail a { display: flex; gap: 8px; padding: 5px 8px; border-radius: var(--radius-sm); }
.rail a:hover { background: var(--code-bg); }
.rail a[aria-current] { background: var(--accent-soft); color: var(--accent); }
.rail .n { margin-left: auto; color: var(--muted); font-variant-numeric: tabular-nums; }
.rail a[aria-current] .n { color: inherit; }
.wrap { min-width: 0; padding: 28px 28px 60px; }
h1 { font-size: 22px; margin: 0 0 4px; letter-spacing: -.01em; }
.folder { color: var(--muted); margin: 0 0 20px; word-break: break-all; }
.folder code { font: 12px var(--mono); }
.cards { display: grid; gap: 12px; grid-template-columns: repeat(auto-fill, minmax(min(100%, 380px), 1fr)); }
.card { display: flex; flex-direction: column; padding: 14px 16px; background: var(--pane); border: 1px solid var(--line); border-radius: var(--radius); }
.card:hover { border-color: var(--line-strong); }
.card-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 10px; justify-content: space-between; }
.card h2 { font-size: 16px; margin: 0; }
.card p { margin: 4px 0 0; color: var(--muted); }
.meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; margin-top: auto; padding-top: 10px; color: var(--muted); font-size: 12px; }
.spacer { flex: 1; }
.chip { font-size: 12px; font-weight: 600; padding: 1px 8px; border-radius: 999px; white-space: nowrap; }
.st-you { background: var(--warn-soft); color: var(--warn-text); }
.st-agent { background: var(--accent-soft); color: var(--accent); }
.st-done { background: var(--ok-soft); color: var(--ok-text); }
.st-bad { background: var(--danger-soft); color: var(--danger-text); }
.new { display: inline-flex; align-items: center; gap: 6px; color: var(--accent); font-weight: 600; }
.new::before { content: ''; width: 7px; height: 7px; border-radius: 50%; background: var(--accent); }
.when { font: 11px var(--mono); }
.empty { color: var(--muted); }
.ver { margin: 28px 0 0; font-size: 12px; color: var(--muted); }
.ver-more { margin: 4px 0 0; font-size: 12px; }
.ver-more a { color: var(--accent); }
/* The server page: a card for each group of numbers. */
.load dl { display: grid; grid-template-columns: auto 1fr; align-items: baseline; gap: 4px 16px; margin: 10px 0 0; }
.load dt { color: var(--muted); }
.load dd { margin: 0; text-align: right; font: 12px var(--mono); font-variant-numeric: tabular-nums; }
.load-lead { margin: 0 0 20px; color: var(--muted); }
.load-note { margin: 16px 0 0; font-size: 12px; color: var(--muted); }
.load-note[data-away] { color: var(--danger-text); }
@media (max-width: 720px) {
  .split { display: block; }
  .rail { display: flex; flex-wrap: wrap; gap: 6px; padding: 8px 12px; border-right: 0; border-bottom: 1px solid var(--line); }
  .rail h2 { display: none; }
  .rail a { flex: none; border: 1px solid var(--line-strong); border-radius: 999px; padding: 3px 10px; }
  .wrap { padding: 20px 16px 40px; }
  .card-head { flex-direction: column; }
}
`

/**
 * The index stylesheet: what it shares with the page (`SHARED_CSS`) and its own rules. The build
 * bakes in only the own rules, minified, and the length of the shared part, which it takes from the
 * page stylesheet's start.
 */
declare const __PARLEY_INDEX_CSS__: string | undefined
declare const __PARLEY_SHARED_LEN__: number
export const INDEX_CSS: string =
  typeof __PARLEY_INDEX_CSS__ === 'string'
    ? CSS.slice(0, __PARLEY_SHARED_LEN__) + __PARLEY_INDEX_CSS__
    : minifyCss(SHARED_CSS + STYLES)

/**
 * With text size and density in it, as `pageStyles` does for the page; made on first use. The
 * server page (lib/server-page.ts) uses it too.
 */
let scaled: string | undefined
export const indexStyles = (): string => (scaled ??= scaleCss(INDEX_CSS) + SCALE_CSS)

/** Most pressing first (waiting for you, then the agent, then finished), newest first within each. */
const when = (e: IndexEntry) => String(e.updated ?? e.created)
export function sortEntries(entries: IndexEntry[]): IndexEntry[] {
  return [...entries].sort((a, b) => RANK[a.on] - RANK[b.on] || when(b).localeCompare(when(a)))
}

/** Documents found in subfolders of an empty folder. */
export interface Nested {
  count: number
  /** A folder at the depth cap has subfolders the walk did not read, so there may be more. */
  atLeast: boolean
  /** Up to three subfolders with the most documents, relative to the folder. */
  names: string[]
}

/**
 * What to do about documents in subfolders: how many, and the commands that serve them. Paths are
 * shell-quoted, and relative to `cwd`, when given, if that is shorter.
 */
export function nestedMessage(dir: string, n: Nested, cwd?: string): string {
  const count = `${n.atLeast ? 'at least ' : ''}${n.count}`
  const serve = n.names.map((name) => `parley serve ${shortArg(join(dir, name), cwd)}`).join(' or ')
  return `${count} ${n.count === 1 && !n.atLeast ? 'is' : 'are'} in subfolders. Serve one: ${serve}`
}

/** Text for an empty index. `nested` describes the documents in subfolders, which `serve` does not list. */
function emptyMessage(dir: string, nested: Nested | undefined): string {
  if (!nested?.count) return 'No documents in this folder yet.'
  return `No documents in this folder, but ${nestedMessage(dir, nested)}`
}

/** `show` keeps only the entries of one filter; anything else shows them all. `stale`: a newer build is on disk than the server runs. */
export function indexPage(
  dir: string,
  entries: IndexEntry[],
  nested?: Nested,
  show?: string,
  stale = false,
): string {
  const filter = FILTERS.find(([key]) => key === show)
  const states: readonly string[] | undefined = filter?.[2]
  const listed = sortEntries(entries).filter((e) => !states || states.includes(e.on))
  const rows = listed
    .map((e) => {
      const [label, cls] = STATE[e.on]
      const unread = e.unread
        ? `<span class="new">${escapeHtml(e.unread)} new repl${e.unread === 1 ? 'y' : 'ies'}</span>`
        : ''
      return `<a class="card" href="${route('/d/')}${escapeHtml(encodeURIComponent(e.id))}" data-on="${escapeHtml(e.on)}">
  <div class="card-head"><h2>${escapeHtml(e.title)}</h2><span class="chip ${cls}">${escapeHtml(label)}</span></div>
  ${e.summary ? `<p>${escapeHtml(e.summary)}</p>` : ''}
  <div class="meta"><span class="detail">${escapeHtml(e.detail)}</span>${unread}<span class="spacer"></span><span class="when">${escapeHtml(when(e).slice(0, 16).replace('T', ' '))}</span></div>
</a>`
    })
    .join('\n')
  const link = (key: string, label: string, n: number, on: boolean) =>
    `<a href="${route('/')}${key ? `?show=${key}` : ''}"${on ? ' aria-current="page"' : ''}>${escapeHtml(label)}<span class="n">${n}</span></a>`
  const rail = [
    ...FILTERS.map(([key, label, of]) =>
      link(
        key,
        label,
        entries.filter((e) => (of as readonly string[]).includes(e.on)).length,
        filter?.[0] === key,
      ),
    ),
    link('', 'All documents', entries.length, !filter),
  ].join('')
  const empty = !entries.length
    ? emptyMessage(dir, nested)
    : `Nothing is ${filter?.[0] === 'finished' ? 'finished' : `${filter?.[1].toLowerCase()}`}.`
  const title = filter?.[1] ?? 'Documents'
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} · parley</title>
<script>${INDEX_SCRIPT}</script>
<style>${indexStyles()}</style>
</head>
<body>
<header class="top"><a class="brand" href="${route('/')}">parley</a><span class="sep">/</span><span>Documents</span>${cornerHtml()}</header>
<div class="split">
<nav class="rail" aria-label="Show"><h2>Show</h2>${rail}</nav>
<main class="wrap">
  <h1>${escapeHtml(title)}</h1>
  <p class="folder"><code>${escapeHtml(dir)}</code> · ${listed.length} document${listed.length === 1 ? '' : 's'}</p>
  <div class="cards">${rows || `<p class="empty">${escapeHtml(empty)}</p>`}</div>
  <p class="ver">parley ${escapeHtml(versionLine())}${stale ? `. ${STALE_SERVER}` : ''}</p>
  <p class="ver-more"><a href="${route('/server')}">Server load</a></p>
</main>
</div>
${SPRITE_HTML}
</body>
</html>
`
}
