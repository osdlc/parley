/**
 * The page shell every kind renders into: the reading, with the contents on its left and the
 * conversation on its right (Threads, Questions, Agent chat). Around it sit the contents button, the
 * status island and the corner island (`page/chrome.ts`), and a line down the right edge that
 * marks every question and thread (`page/marks.ts`). The Style setting floats those pieces over
 * the reading (Islands) or sets them in one top bar, with the two panes as columns on a wide
 * screen (Bars).
 * The markup is here; the styles, the inline script and each feature's markup live under `page/`.
 */
import { authorLine } from './agent-line.ts'
import { createHash } from 'node:crypto'

import type { DocMeta, Question, Section } from './doc.ts'
import { embedJson, escapeHtml, priorityRank } from './doc.ts'
import { questionHash } from './lifecycle.ts'
import { ANNO_HTML } from './page/annotations.ts'
import { THREAD_HEAD_HTML } from './page/thread-view.ts'
import {
  islandHtml,
  KEYS_SHEET_HTML,
  SETTINGS_BTN_HTML,
  TALK_HTML,
  THUMB_HTML,
} from './page/chrome.ts'
import { CANVAS_HTML, CANVAS_NOTE_HTML } from './page/canvas.ts'
import { cornerHtml, FOLD_CLOSE } from './page/corner.ts'
import { CLIENT } from './page/client.ts'
import { CHAT_HTML, COMPOSER_HTML, sectionHtml } from './page/comments.ts'
import { EXPORT_SHEET_HTML } from './page/export-sheet.ts'
import { NAME_BUTTON_HTML, NAME_SHEET_HTML } from './page/identity.ts'
import { SHARE_BUTTON_HTML, SHARE_SHEET_HTML } from './page/lan-share.ts'
import { FINISH_SHEET_HTML, REVIEW_PROGRESS_HTML, REVIEW_STATE_HTML } from './page/finish.ts'
import { closeBtn, ctl, showBtn, SPRITE_HTML } from './page/icons.ts'
import { LIGHTBOX_HTML } from './page/lightbox.ts'
import { LINE_HTML } from './page/marks.ts'
import { PANES_BOOT_JS, renderNav } from './page/navigation.ts'
import { panelBtn, RAILS_HTML } from './page/panels.ts'
import {
  ABOUT_LINK_HTML,
  INTRO_HTML,
  type ServerInfo,
  SETTINGS_HTML,
  STALE_SERVER,
} from './page/orientation.ts'
import { PALETTE_BTN_HTML, PALETTE_HTML } from './page/palette.ts'
import { questionLink, renderQuestionBar, SEND_RULE_HTML } from './page/questions.ts'
import { LAYOUT_PREF } from './page/preferences.ts'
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
  /** For a node inside a block that no section's HTML holds (a table's cell), the section that lists it. */
  within?: Record<string, string>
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
  /** The id of the folder its server serves. A page that has it is a server's, also while none answers. */
  folder?: string | undefined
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
 * first section, a node its block places (`within`: a table's cell, a chart's mark) to that section,
 * the document id to the whole-document section. A comment on any other node has no section, so the
 * page does not show it.
 */
export function sectionOf(page: Page): Record<string, string> {
  const out: Record<string, string> = Object.create(null)
  out[page.meta.id] = page.meta.id
  for (const e of page.nav) {
    out[e.id] = e.id
    if (e.blockId) out[e.blockId] ??= e.id
    for (const m of e.html.matchAll(/data-node="([^"]+)"/g)) if (m[1]) out[m[1]] ??= e.id
  }
  for (const [id, section] of Object.entries(page.within ?? {}))
    if (out[section]) out[id] ??= out[section]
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
  const author = authorLine(meta.author)
  return [
    author ? `By ${escapeHtml(author)}` : '',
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
  const placed = new Set(
    page.questions.filter((p) => p.place !== 'end' || p.q.about).map((p) => p.q.id),
  )
  const data = {
    doc: meta.id,
    // The script reads only each item's id and number: its detail is already in the reading, and
    // leaving out its source keeps any path in it off the page.
    nav: page.nav.map((e) => (e.n != null ? { id: e.id, n: e.n } : { id: e.id })),
    questions: questions.map((q) => ({ ...q, hash: questionHash(q) })),
    revision: meta.revision ?? 1,
    author: meta.author && {
      line: authorLine(meta.author),
      model: meta.author.model,
      harness: meta.author.harness,
    },
    ask: ASK_VALUE,
    seed: page.seed,
    ...(page.static ? { static: true } : {}),
    ...(page.folder ? { served: page.folder } : {}),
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
  const exportBtns = `<span class="split-btn" id="export-btns"><button id="export" type="button" class="quiet" title="Show the answers JSON">${ctl('code', 'Export')}</button><button id="export-download" type="button" class="quiet" title="Download ${escapeHtml(meta.id)}.answers.json" >${ctl('download', 'Download')}</button></span>`
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(meta.title)}</title>
<style>${pageStyles(CSS, page.css ?? '')}</style>
</head>
<body data-layout="${meta.layout ?? 'linear'}" data-doc="${escapeHtml(meta.id)}"${page.details ? ' data-details' : ''}>
<script>${PANES_BOOT_JS}</script>
<header class="bar">
  <div class="bar-left">${THUMB_HTML}<div class="top-title" data-live="title"><h1 title="${escapeHtml(meta.title)}">${escapeHtml(meta.title)}</h1></div></div>
  ${islandHtml({
    meter: renderQuestionBar(questions),
    state: `<span id="written" hidden></span>${LISTENER_HTML}${REVIEW_PROGRESS_HTML}<span id="persist" class="pill" title="Where answers are saved">…</span>`,
    actions: `${UNREAD_HTML}${SEND_ALL_HTML}<span class="grow"></span>${exportBtns}${REVIEW_STATE_HTML}`,
  })}
  <div class="bar-right">${cornerHtml({ talk: TALK_HTML, tools: PALETTE_BTN_HTML + NAME_BUTTON_HTML + SHARE_BUTTON_HTML + SETTINGS_BTN_HTML, rows: [LAYOUT_PREF], foot: ABOUT_LINK_HTML })}</div>
</header>
${FINISH_SHEET_HTML}
${SETTINGS_HTML(meta, page.server)}
${PALETTE_HTML}
${LIGHTBOX_HTML}
${VIEWER_HTML}
${EXPORT_SHEET_HTML}
${SHARE_SHEET_HTML}
${NAME_SHEET_HTML}
${KEYS_SHEET_HTML}
<main class="split" id="split">
  <div class="pane nav-pane" id="nav-pane">
    <div class="pane-head nav-top"><span class="eyebrow">Contents</span>${panelBtn('nav')}${FOLD_CLOSE}</div>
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
    <div class="banners"><div id="sb-banner" class="banner sb-banner" role="status" hidden></div>${STALE_HTML}${CANVAS_NOTE_HTML}${page.server?.stale ? `<div class="banner" role="status">${STALE_SERVER}</div>` : ''}</div>
    <section class="pane left" id="left" data-live="left"><div class="left-inner">${docHead(page)}${page.left}</div></section>
    ${CANVAS_HTML}
  </div>
  <div class="gutter" data-gutter="right" role="separator" aria-orientation="vertical" aria-controls="conv" aria-label="Conversation width" tabindex="0"></div>
  <aside class="conv" id="conv" aria-label="Conversation">
    <button type="button" class="conv-grab" title="Bring the conversation back up" aria-label="Bring the conversation back up"></button>
    <div class="conv-head"><div class="tabs" role="tablist" aria-label="Conversation">
      <button type="button" role="tab" id="tab-threads" data-tab="threads" aria-controls="panel-threads" aria-selected="true" title="Threads">${ctl('comment', 'Threads')}<span class="tab-n" id="n-threads"></span></button><button type="button" role="tab" id="tab-questions" data-tab="questions" aria-controls="panel-questions" aria-selected="false" tabindex="-1" title="Questions">${ctl('question', 'Questions')}<span class="tab-n" id="n-questions"></span></button><button type="button" role="tab" id="tab-doc" data-tab="doc" aria-controls="panel-doc" aria-selected="false" tabindex="-1" title="Agent chat">${ctl('chat', 'Agent chat')}<span class="tab-n" id="n-doc"></span></button>
    </div>${panelBtn('right')}${closeBtn('data-conv-close aria-label="Close the conversation"', 'Close', 'Close the conversation (])')}</div>
    ${INTRO_HTML}
    <div class="panel" id="panel-threads" role="tabpanel" aria-labelledby="tab-threads">
      <div class="filters" id="filters" role="group" aria-label="Show threads"><button type="button" class="filter" data-filter="" aria-pressed="true">All</button><button type="button" class="filter" data-filter="new" aria-pressed="false">New reply</button><button type="button" class="filter" data-filter="waiting" aria-pressed="false">Waiting</button><button type="button" class="filter" data-filter="draft" aria-pressed="false">Drafts</button></div>
      <div class="here" id="here" role="group" aria-label="On this item" hidden><span class="here-name" id="here-name"></span>${showBtn('', ' id="show-here"')}<button type="button" id="comment-here" class="quiet" data-comment-on="" title="Comment on the selected item (c)">${ctl('comment', 'Comment')}</button></div>
      ${THREAD_HEAD_HTML}
      <div class="pane right" id="right" data-live="right">
        ${page.nav.map((e) => sectionHtml(e.id, { heading: `${e.n != null ? `${e.n}. ` : ''}${escapeHtml(e.title)}`, questions: qLinks(e.id) })).join('\n')}
        <p class="elsewhere eyebrow" hidden>Elsewhere</p>
        <p class="empty muted">No threads yet. Select an item or some words to comment.</p>
      </div>
      <div class="composer-slot" id="composer-slot">${COMPOSER_HTML}</div>
    </div>
    <div class="panel" id="panel-questions" role="tabpanel" aria-labelledby="tab-questions" hidden>
      ${SEND_RULE_HTML}
      <div class="pane qpane" id="qpane" data-live="questions">${
        questions.length
          ? questions.map((q) => renderQuestion(q, placed.has(q.id), meta)).join('')
          : '<p class="empty muted">This document asks no questions.</p>'
      }</div>
      <div class="q-finish say"><span id="q-finish-text" class="muted"></span><button type="button" class="primary" data-finish title="Finish review">${ctl('flag', 'Finish review')}</button></div>
    </div>
    <div class="panel" id="panel-doc" role="tabpanel" aria-labelledby="tab-doc" hidden>
      <div class="pane docpane" id="docpane" data-live="general">${sectionHtml(meta.id, { cls: 'general', lead: '<h2>About the whole document</h2><p class="muted">One conversation with the agent about the document as a whole (m). Anything for the verdict goes in Finish review.</p>' })}</div>
      ${CHAT_HTML}
    </div>
  </aside>
  ${RAILS_HTML}
</main>
${LINE_HTML}
${NOTICE_HTML}
${ANNO_HTML}
${SPRITE_HTML}
<script id="parley-data" type="application/json">${embedJson(data)}</script>
<script>${CLIENT}</script>
</body>
</html>
`
}
