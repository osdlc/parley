/**
 * The page shell every kind renders into, in three panes: the contents tree on the left, the
 * reading in the centre, and the conversation on the right (Threads, Questions, Chat),
 * under a thin top bar and over a quiet status bar. On a wide screen a side pane can collapse to a
 * rail that opens it over the reading. Below 760 px the panes become bottom tabs.
 * The markup is here; the styles, the inline script and each feature's markup live under `page/`.
 */
import { createHash } from 'node:crypto'

import type { DocMeta, Question, Section } from './doc.ts'
import { embedJson, escapeHtml, priorityRank } from './doc.ts'
import { questionHash } from './lifecycle.ts'
import { ANNO_HTML } from './page/annotations.ts'
import { CLIENT } from './page/client.ts'
import { CHAT_HTML, COMPOSER_HTML, sectionHtml } from './page/comments.ts'
import { EXPORT_SHEET_HTML } from './page/export-sheet.ts'
import { NAME_BUTTON_HTML, NAME_SHEET_HTML } from './page/identity.ts'
import { SHARE_BUTTON_HTML, SHARE_SHEET_HTML } from './page/lan-share.ts'
import { FINISH_SHEET_HTML, REVIEW_PROGRESS_HTML, REVIEW_STATE_HTML } from './page/finish.ts'
import {
  COMMENT_ICON,
  ICON_DOC,
  ICON_GEAR,
  ICON_PIN,
  ICON_QUESTION,
  ICON_SEARCH,
  ICON_SIDEBAR_L,
  ICON_SIDEBAR_R,
} from './page/icons.ts'
import { LIGHTBOX_HTML } from './page/lightbox.ts'
import { PANES_BOOT_JS, renderNav } from './page/navigation.ts'
import { INTRO_HTML, type ServerInfo, SETTINGS_HTML, STALE_SERVER } from './page/orientation.ts'
import { PALETTE_BTN_HTML, PALETTE_HTML } from './page/palette.ts'
import { questionLink, renderQuestionBar, SEND_RULE_HTML } from './page/questions.ts'
import { pageStyles } from './page/scale.ts'
import { SEND_ALL_HTML } from './page/send.ts'
import { LISTENER_HTML, NOTICE_HTML, STALE_HTML } from './page/status.ts'
import { CSS } from './page/styles.ts'
import { UNREAD_HTML } from './page/unread.ts'
import { VIEWER_HTML } from './page/viewer.ts'
import { ASK_VALUE, renderQuestion } from './question.ts'

/**
 * The parts of a page before they are joined into HTML: the reading column, the contents, the
 * questions. What `compose` returns.
 *
 * @experimental
 */
export interface Page {
  meta: DocMeta
  /** When the document was last written, as the header shows it. */
  updated?: string | undefined
  /** The same time as an ISO stamp; the page's script shows it in the reader's time zone. */
  updatedIso?: string | undefined
  /** Whether the conversation pane opens on a first visit to a wide screen: the page has questions or findings. */
  details?: boolean
  /** HTML for the reading column. */
  left: string
  /** Styles of the block types on the page that carry their own; after the page stylesheet. */
  css?: string | undefined
  /** The sections of the Threads tab and the contents, in order; also the j/k order. */
  nav: Section[]
  /** Titles for selectable nodes that live inside a section (e.g. columns inside a table). */
  titles?: Record<string, string>
  /** Optional links to sibling pages. */
  links?: { href: string; label: string }[] | undefined
  /**
   * Every question on the page in reading order, with where it sits: `center` in a question block
   * (which leaves a marker in the reading), `section` about an item (its Threads section links to
   * it), `end` about nothing. Every question is answered in the Questions tab.
   */
  questions: PlacedQuestion[]
  /** The server that renders the page, for About; a static page has none. */
  server?: ServerInfo | undefined
  /** The answers a static copy starts from (`RenderOptions.answers`). */
  seed?: unknown
  /** The page never calls a server (`RenderOptions.static`). */
  static?: boolean | undefined
  /** The path the server is mounted under (\`RenderOptions.base\`). */
  base?: string | undefined
  /** The ids that get a Keep / Drop toggle: the document has `keep: true`. */
  keep?: string[] | undefined
}

export interface PlacedQuestion {
  q: Question
  place: 'center' | 'section' | 'end'
  /** For `section`: the Threads section that links to it. For `center`: its question block. */
  section?: string
}

/**
 * Map every selectable node id to the Threads section that shows its comments; a block maps to its
 * first section, the document id to the whole-document section. A comment on any other node has no
 * section, so the page does not show it.
 */
export function sectionOf(page: Page): Record<string, string> {
  const out: Record<string, string> = Object.create(null)
  out[page.meta.id] = page.meta.id
  for (const e of page.nav) {
    out[e.id] = e.id
    if (e.blockId) out[e.blockId] ??= e.id
    for (const m of e.html.matchAll(/data-node="([^"]+)"/g)) if (m[1]) out[m[1]] ??= e.id
  }
  return out
}

function blockTitles(page: Page): Record<string, string> {
  const out: Record<string, string> = Object.create(null)
  for (const e of page.nav) if (e.blockId) out[e.blockId] ??= e.block ?? e.blockId
  return out
}

/** The line over the title: who wrote the document, its revision and when it was last written. */
function byline(page: Page): string {
  const { meta } = page
  return [
    meta.author?.agent ? `By ${escapeHtml(meta.author.agent)}` : '',
    meta.revision ? `Revision ${escapeHtml(meta.revision)}` : '',
    page.updated
      ? `Updated <time${page.updatedIso ? ` datetime="${escapeHtml(page.updatedIso)}" data-local-time` : ''}>${escapeHtml(page.updated)}</time>`
      : meta.created
        ? `Created ${escapeHtml(meta.created)}`
        : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

/** The head of the reading: the byline, the title and the summary. */
function docHead(page: Page): string {
  const by = byline(page)
  return `<header class="doc-head">${by ? `<p class="byline">${by}</p>` : ''}<p class="doc-title">${escapeHtml(page.meta.title)}</p>${page.meta.summary ? `<p class="summary">${escapeHtml(page.meta.summary)}</p>` : ''}</header>`
}

/** A pane's pin button: pressed, it is pinned beside the reading; else it is a rail. */
const pinBtn = (k: string, name: string) =>
  `<button type="button" class="bar-btn pin-btn" data-pin="${k}" aria-pressed="true">${ICON_PIN}<span class="sr-only">Pin the ${name}</span></button>`

const digest = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 16)

/**
 * The page, stamped with two digests. `version` covers the whole page but its update time: a page that lost its live
 * connection compares it with the served one to learn the document was rewritten. `shell` covers
 * the page outside its `data-live` regions (styles, script, chrome): a rewritten document whose
 * shell is unchanged is swapped into the open page region by region; any other reloads it.
 */
export function renderPage(page: Page): string {
  const { id, repo } = page.meta
  const bare: Page = {
    meta: { id, title: '', created: '', ...(repo ? { repo } : {}) },
    left: '',
    css: page.css,
    nav: [],
    questions: [],
    server: page.server,
  }
  const shell = digest(renderPageWith(bare, '', ''))
  // The update time is left out of `version`: a rewrite that renders the same page leaves it as it is.
  const version = digest(
    renderPageWith({ ...page, updated: undefined, updatedIso: undefined }, '', shell),
  )
  return renderPageWith(page, version, shell)
}

function renderPageWith(page: Page, version: string, shell: string): string {
  const { meta } = page
  // Blocking, then high-priority questions come first in the meter and the Questions tab; the sort is stable.
  const questions = page.questions.map((p) => p.q).sort((a, b) => priorityRank(a) - priorityRank(b))
  const data = {
    doc: meta.id,
    // The script reads only each item's id and number: its detail is already in the reading, and
    // leaving out its source keeps any path in it off the page.
    nav: page.nav.map((e) => (e.n != null ? { id: e.id, n: e.n } : { id: e.id })),
    questions: questions.map((q) => ({ ...q, hash: questionHash(q) })),
    revision: meta.revision ?? 1,
    ask: ASK_VALUE,
    seed: page.seed,
    ...(page.static ? { static: true } : {}),
    ...(page.base ? { base: page.base } : {}),
    version,
    shell,
    storybookStart: meta.storybookStart,
    keep: page.keep ?? [],
    layout: meta.layout ?? 'linear',
    nodeTitles: {
      ...page.titles,
      ...Object.fromEntries(page.nav.map((e) => [e.id, e.title])),
      ...blockTitles(page),
      [meta.id]: 'About the whole document',
    },
    sectionOf: sectionOf(page),
    // The item each question is counted under in the contents tree.
    qAt: Object.fromEntries(
      page.questions.flatMap((p) => (p.section ? [[p.q.id, p.section]] : [])),
    ),
  }
  // The conversation pane holds every question; a question block leaves a marker in the reading.
  const qLinks = (id: string) =>
    page.questions
      .filter((p) => p.place === 'section' && p.section === id)
      .map((p) => questionLink(p.q))
      .join('')
  // The phone's bottom tabs are a view switcher (toggle buttons in a nav), not a tablist: Contents
  // and Read pick a pane, not a conversation tab, and the conversation keeps its own tablist.
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(meta.title)}</title>
<style>${pageStyles(CSS, page.css ?? '')}</style>
</head>
<body data-layout="${meta.layout ?? 'linear'}"${page.details ? ' data-details' : ''}>
<script>${PANES_BOOT_JS}</script>
<header class="top">
  <button type="button" class="bar-btn" data-toggle="nav" aria-controls="nav-pane" aria-expanded="false" title="Contents ([)">${ICON_SIDEBAR_L}<span class="sr-only">Contents</span></button>
  <div class="top-title" data-live="title"><h1 title="${escapeHtml(meta.title)}">${escapeHtml(meta.title)}</h1></div>
  <div class="slot" data-live="qbar">${renderQuestionBar(questions)}</div>
  <span class="grow"></span>
  ${PALETTE_BTN_HTML(ICON_SEARCH)}
  <div class="top-tools">${NAME_BUTTON_HTML}${SHARE_BUTTON_HTML}<span class="split-btn" id="export-btns"><button id="export" type="button" class="quiet" title="Show the answers JSON">Export</button><button id="export-download" type="button" class="quiet" title="Download ${escapeHtml(meta.id)}.answers.json" aria-label="Download answers JSON">↓</button></span>${REVIEW_STATE_HTML}</div>
  <button type="button" class="bar-btn" data-toggle="right" aria-controls="conv" aria-expanded="false" title="Conversation (])">${ICON_SIDEBAR_R}<span class="sr-only">Conversation</span></button>
</header>
${FINISH_SHEET_HTML}
${SETTINGS_HTML(meta, page.server)}
${PALETTE_HTML}
${LIGHTBOX_HTML}
${VIEWER_HTML}
${EXPORT_SHEET_HTML}
${SHARE_SHEET_HTML}
${NAME_SHEET_HTML}
<main class="split" id="split">
  <button type="button" class="rail" data-rail="nav" aria-controls="nav-pane" aria-expanded="false">${ICON_SIDEBAR_L}<span class="rail-label">Contents</span></button>
  <div class="pane nav-pane" id="nav-pane">
    <div class="pane-head nav-top"><span class="eyebrow">Contents</span>${pinBtn('nav', 'contents')}</div>
    <nav class="nav" id="nav" aria-label="Contents" data-live="nav">
      ${renderNav(page.nav)}
    </nav>
    <div class="nav-foot" data-live="docs">${
      page.links?.length
        ? `<label class="menu-row"><span class="menu-label">Other documents</span><select id="docs" class="quiet">
      <option value="">Choose…</option>${page.links.map((l) => `<option value="${escapeHtml(l.href)}">${escapeHtml(l.label)}</option>`).join('')}
    </select></label>`
        : ''
    }</div>
  </div>
  <div class="gutter" data-gutter="nav" role="separator" aria-orientation="vertical" aria-controls="nav-pane" aria-label="Contents width" tabindex="0"></div>
  <div class="center">
    <div class="banners"><div id="sb-banner" class="banner sb-banner" role="status" hidden></div>${STALE_HTML}${page.server?.stale ? `<div class="banner" role="status">${STALE_SERVER}</div>` : ''}</div>
    <section class="pane left" id="left" data-live="left"><div class="left-inner">${docHead(page)}${page.left}</div></section>
  </div>
  <div class="gutter" data-gutter="right" role="separator" aria-orientation="vertical" aria-controls="conv" aria-label="Conversation width" tabindex="0"></div>
  <button type="button" class="rail" data-rail="right" aria-controls="conv" aria-expanded="false">${COMMENT_ICON}<span class="rail-label">Conversation</span><span class="rail-n" id="r-threads" hidden></span><span class="rail-n rail-q" id="r-questions" hidden></span></button>
  <aside class="conv" id="conv" aria-label="Conversation">
    <div class="conv-head"><div class="tabs" role="tablist" aria-label="Conversation">
      <button type="button" role="tab" id="tab-threads" data-tab="threads" aria-controls="panel-threads" aria-selected="true">Threads<span class="tab-n" id="n-threads"></span></button><button type="button" role="tab" id="tab-questions" data-tab="questions" aria-controls="panel-questions" aria-selected="false" tabindex="-1">Questions<span class="tab-n" id="n-questions"></span></button><button type="button" role="tab" id="tab-doc" data-tab="doc" aria-controls="panel-doc" aria-selected="false" tabindex="-1">Chat<span class="tab-n" id="n-doc"></span></button>
    </div>${pinBtn('right', 'conversation')}</div>
    <div class="panel" id="panel-threads" role="tabpanel" aria-labelledby="tab-threads">
      ${INTRO_HTML}
      <div class="here" id="here" hidden><span class="eyebrow">On this item</span><button type="button" id="goto-here" class="quiet" title="Scroll the reading to this item">Go to</button><button type="button" id="comment-here" class="quiet" data-comment-on="" title="Comment on the selected item (c)">${COMMENT_ICON}<span>Comment</span></button></div>
      <div class="composer-slot">${COMPOSER_HTML}</div>
      <div class="filters" id="filters" role="group" aria-label="Show threads"><button type="button" class="chip" data-filter="" aria-pressed="true">All</button><button type="button" class="chip" data-filter="new" aria-pressed="false">New reply</button><button type="button" class="chip" data-filter="waiting" aria-pressed="false">Waiting</button><button type="button" class="chip" data-filter="draft" aria-pressed="false">Drafts</button></div>
      <div class="pane right" id="right" data-live="right">
        ${page.nav.map((e) => sectionHtml(e.id, { heading: `${e.n != null ? `${e.n}. ` : ''}${escapeHtml(e.title)}`, questions: qLinks(e.id) })).join('\n')}
        <p class="elsewhere eyebrow" hidden>Elsewhere</p>
        <p class="empty muted">No threads yet. Select an item or some words to comment.</p>
      </div>
    </div>
    <div class="panel" id="panel-questions" role="tabpanel" aria-labelledby="tab-questions" hidden>
      ${SEND_RULE_HTML}
      <div class="pane qpane" id="qpane" data-live="questions">${
        questions.length
          ? questions.map((q) => renderQuestion(q, false, meta)).join('')
          : '<p class="empty muted">This document asks no questions.</p>'
      }</div>
      <div class="q-finish"><span id="q-finish-text" class="muted"></span><button type="button" class="quiet" data-finish>Finish review</button></div>
    </div>
    <div class="panel" id="panel-doc" role="tabpanel" aria-labelledby="tab-doc" hidden>
      <div class="pane docpane" id="docpane" data-live="general">${sectionHtml(meta.id, { cls: 'general', lead: '<h2>About the whole document</h2><p class="muted">One conversation with the agent about the document as a whole (m). Anything for the verdict goes in Finish review.</p>' })}</div>
      ${CHAT_HTML}
    </div>
  </aside>
</main>
<footer class="status">${LISTENER_HTML}${REVIEW_PROGRESS_HTML}<span id="persist" class="pill" title="Where answers are saved">…</span>${SEND_ALL_HTML}${UNREAD_HTML}<span class="grow"></span><span class="keys" aria-hidden="true"><kbd>j</kbd><kbd>k</kbd> items <kbd>n</kbd> question <kbd>u</kbd> reply <kbd>c</kbd> comment <kbd>m</kbd> message</span><button type="button" id="settings-btn" class="bar-btn" aria-haspopup="dialog" title="Settings, keys and export">${ICON_GEAR}<span>Settings</span></button></footer>
<nav class="tabbar" aria-label="Views"><button type="button" data-view="nav">${ICON_SIDEBAR_L}Contents</button><button type="button" data-view="read">${ICON_DOC}Read</button><button type="button" data-view="threads">${COMMENT_ICON}Threads<span class="tab-n" id="v-threads"></span></button><button type="button" data-view="questions">${ICON_QUESTION}Questions<span class="tab-n" id="v-questions"></span></button></nav>
${NOTICE_HTML}
${ANNO_HTML}
<script id="parley-data" type="application/json">${embedJson(data)}</script>
<script>${CLIENT}</script>
</body>
</html>
`
}
