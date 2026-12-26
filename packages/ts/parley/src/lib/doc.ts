import { posix } from 'node:path'

import {
  encodePath,
  escapeHtml,
  linkHtml,
  linkTarget as kitLinkTarget,
  prose,
  route,
  wikilinkHtml,
} from './prose-kit.ts'
import { sourceUrl } from './source-url.ts'

export { escapeHtml, encodePath, linkHtml, prose, wikilinkHtml }

/** `linkTarget` from the kit, with `fromRel` (the linking file's repo path) as the base of a relative path. */
export const linkTarget = (href: string, fromRel?: string) =>
  kitLinkTarget(
    href,
    fromRel === undefined
      ? undefined
      : (p) => posix.normalize(posix.join(posix.dirname(fromRel), p)),
  )

/**
 * The envelope every parley document shares, plus the answers file that
 * reviewers write and agents read back.
 *
 * A parley document is a typed data structure an agent generates: a list of
 * blocks, each of a small reusable type (`blocks/types.ts`), composed into one
 * self-contained HTML page. Every node that a reviewer might comment on
 * carries a stable `id`; comments and choices are keyed by document id and
 * node id, never by position, so an agent can regenerate the page and the
 * answers still attach.
 */

/**
 * Where a thing lives in code: an LSP Location. `uri` is a path from the
 * repository root (preferred), or an absolute path or `file://` URI, which the
 * page shows as the file name linked to the local file or the reader's editor.
 * `range` is zero-based line and character, end exclusive, as in the Language
 * Server Protocol.
 */
export interface Position {
  line: number
  character: number
}

/** A source file, and the lines of it when `range` is given. */
export interface Source {
  uri: string
  range?: { start: Position; end: Position }
}

/** Any addressable thing on the page. */
export interface Node {
  id: string
  /** Where this thing lives in code; a repo path renders with a served view and a GitHub permalink. */
  source?: Source | Source[]
}

/** The repository the document's sources point into. */
export interface Repo {
  /** e.g. https://github.com/owner/name */
  remote: string
  /** The commit the sources were read at; permalinks pin to it. */
  commit: string
}

/**
 * A live Storybook story, embedded as `<storybook>/iframe.html?id=<id>`, so any running Storybook
 * works and none needs an addon. A bare string is the story id.
 */
export interface StoryRef {
  /** The story id, e.g. `explore-file-view--tabs-today`, as `<storybook>/index.json` lists it. */
  id: string
  title?: string
  /** Storybook globals, e.g. `theme:dark`. */
  globals?: string
  /** Frame height in pixels; default 480. */
  height?: number
  /** The width the story lays out at, in pixels; default 1440. The page scales it down to fit. */
  width?: number
  /** This story's Storybook base URL; defaults to the document's `storybook`. */
  storybook?: string
}

/**
 * A screenshot or a short video. `path` is from the repository root (served by the server's
 * `/f/`), or `x/<file>` for one in the `x/` folder beside the document. A bare string is the path.
 */
export interface Shot {
  path: string
  caption?: string
  /** Names the shot so its `regions` have node ids (`<id>.<region>`). Only in a `story` block. */
  id?: string
  /** Boxes the agent marks on the image, each one a node a reviewer comments on. Not on a video. */
  regions?: Region[]
}

/**
 * A box the agent marks on an image. `box` is a fraction of the image width and height, 0 to 1, so
 * it stays right when the image is scaled. The comment node is `<owner id>.<region id>`.
 */
export interface Region {
  /** Lower case letters, digits and dashes; no dot. */
  id: string
  title: string
  box: { x: number; y: number; w: number; h: number }
  /** A line in the image's details. */
  detail?: string
}

/** Live stories and screenshots shown side by side, on a question, an option or a `story` block. */
export interface Media {
  stories?: (string | StoryRef)[]
  shots?: (string | Shot)[]
}

/** One option in a choice question. */
export interface Option extends Node, Media {
  title: string
  /** Why one would pick this; trade-offs. */
  detail?: string
}

/** How much a question's answer matters, most first. */
export const QUESTION_PRIORITIES = ['blocking', 'high', 'normal', 'low'] as const
export type QuestionPriority = (typeof QUESTION_PRIORITIES)[number]

/** The priority's index in `QUESTION_PRIORITIES`, most important first; an unknown value ranks as normal. */
export const priorityRank = (q: { priority?: QuestionPriority }): number => {
  const rank = QUESTION_PRIORITIES.indexOf(q.priority ?? 'normal')
  return rank < 0 ? QUESTION_PRIORITIES.indexOf('normal') : rank
}

/** The label a question's card and link carry; none for normal. */
export const PRIORITY_LABEL: Record<Exclude<QuestionPriority, 'normal'>, string> = {
  blocking: 'Blocking',
  high: 'High priority',
  low: 'Low priority',
}

/** True for a priority that carries a label; an unchecked value, which can be any text, is not one. */
export const labelled = (p: string | undefined): p is keyof typeof PRIORITY_LABEL =>
  p !== undefined && Object.hasOwn(PRIORITY_LABEL, p)

/** The label in lower case for a digest or export line (`high priority`); none for normal or unset. */
export const priorityWord = (p: QuestionPriority | undefined): string | undefined =>
  labelled(p) ? PRIORITY_LABEL[p].toLowerCase() : undefined

/** A decision the agent needs from the reviewer. */
export interface Question extends Node, Media {
  prompt: string
  kind: 'single' | 'multi' | 'text'
  options?: Option[]
  /** Option id the agent recommends, shown first and marked. */
  recommended?: string
  /** Node id this question is about; selecting the question selects the node. */
  about?: string
  /** A heading shown on the question's card in the Questions tab. */
  group?: string
  /**
   * `closed` once settled: the page collapses it and shows the decided option. Default `open`. A
   * reviewer's reopen (`Choice.reopened`) overrides it until the agent settles it (`reopenHolds`).
   */
  status?: 'open' | 'closed'
  /** One line on how it was settled, shown on a closed question. */
  resolution?: string
  /** How much the answer matters to the agent. Default `normal`; `blocking`, then `high`, show first and marked. */
  priority?: QuestionPriority
}

/** How the page lays the blocks out: one reading column, or a canvas to pan and zoom. */
export const PAGE_LAYOUTS = ['linear', 'canvas'] as const
export type Layout = (typeof PAGE_LAYOUTS)[number]

/** The fields of a document other than its blocks. */
export interface DocMeta {
  /** Stable slug; also the file stem and the answers key. */
  id: string
  title: string
  summary?: string
  /** ISO date. */
  created: string
  author?: { agent?: string; model?: string; harness?: string; session?: string }
  repo?: Repo
  questions?: Question[]
  /**
   * Bumped on every rewrite that changes the questions. Answers record the revision they were
   * given at, and the page shows it.
   */
  revision?: number
  /** The Storybook base URL stories embed from, e.g. `http://localhost:6006`. */
  storybook?: string
  /** Shown when a Storybook does not answer: the command that starts it. */
  storybookStart?: string
  /** Show a Keep / Drop toggle on each figure, story, steps, finding and evidence (lib/keep.ts). */
  keep?: boolean
  /** How the page lays the blocks out. Default `linear`. */
  layout?: Layout
}

/**
 * One item a block renders: a row of the contents tree, a Threads section, and its detail. The
 * reading shows the item itself (the block's `left`), and its detail folded under it.
 */
export interface Section {
  id: string
  /** Display number within its block; omit for unnumbered sections. */
  n?: number
  title: string
  /** The word on an untitled fold's control, when it is not "More". */
  label?: string
  /** One line beside the title on the item's fold, for an item the reading does not already show as a row. */
  summary?: string
  /**
   * The item's detail, folded in the reading under the item ({@link moreSlot}) or after its block.
   * Empty for an item the reading shows in full.
   */
  html: string
  /** A label the contents tree nests the item under inside its block, e.g. an operation's phase. */
  group?: string | undefined
  /** Set by a heading block: the level (1 to 3) of the section it starts. */
  level?: number
  /** The block this section belongs to; compose fills it in for the navigation. */
  block?: string
  /** Where the node lives in code, shown under the section heading. */
  source?: Source | Source[] | undefined
  /** The block id; compose fills it in so a selection inside a block can attach to it. */
  blockId?: string
}

export interface BlockOut {
  /** HTML for the reading column. A {@link moreSlot} in it places an item's detail there. */
  left: string
  sections: Section[]
  /** Titles for selectable nodes inside a section, e.g. columns inside a table. */
  titles?: Record<string, string>
  /**
   * For each inner node in `titles`, the section that lists it, e.g. a column's table; a question
   * about the node sits under that section. A node not listed here has no section, and a question
   * about it goes to the end.
   */
  within?: Record<string, string>
}

/**
 * Where an item's detail goes in the block's reading HTML, e.g. inside its row. `titled`: the fold
 * names the item, for a place where the reading does not show its title (a diff line). An item
 * with detail and no slot gets a titled fold after its block.
 */
export function moreSlot(id: string, titled = false): string {
  return `<!--more${titled ? '+' : ''}:${escapeHtml(id)}-->`
}

/**
 * Who wrote an item: a person's id and name, and whether their agent wrote it for them. The
 * server stamps it when the item is first stored (lib/who.ts): the person running parley on the
 * local page, a guest by the name their browser gave on the network link, the agent as the person
 * running it. It may be absent: an agent change with no owner, or a static page.
 */
export interface Who {
  id: string
  name?: string | undefined
  agent?: true | undefined
}

/** One reviewer comment on a node (or a file, `f:<path>`), on words in it, or on a region of an image. */
export interface Comment {
  id: string
  node: string
  text: string
  at: string
  by?: string
  resolved?: boolean
  /**
   * Where in the node: exact words (a W3C TextQuoteSelector), or a box on an image or PDF page
   * (a FragmentSelector, `xywh=percent:x,y,w,h`, `page=N&` first on a PDF). On a file opened in
   * the viewer the node is `f:<repo path>`. A box drawn on an image in the reading is on the
   * image's item; `src` names the image when the item is not the image's own figure.
   */
  selector?:
    | { type: 'TextQuoteSelector'; exact: string; prefix?: string; suffix?: string }
    | { type: 'FragmentSelector'; conformsTo?: string; value: string; src?: string }
  /**
   * A small PNG of the marked region, saved by the page: `x/crops/<doc id>/<comment id>.png`,
   * beside the documents. A box drawn on an image or PDF page has one, and so does a comment on a
   * region the agent marked, when the page could draw it.
   */
  crop?: string
  /** When the reviewer sent it to the agent; unsent comments are still being written. */
  sent?: string
  /** The conversation under it, in order: the agent's answers and the reviewer's replies. */
  replies?: Message[]
  /** When the reviewer marked the thread seen without a reply; see lib/ack.ts. */
  reviewerAck?: string
  /** When the agent marked the thread seen without a reply; see lib/ack.ts. */
  agentAck?: string
  /** Who wrote the comment. */
  who?: Who | undefined
}

/**
 * One message in the thread under a comment or a question asked back. The agent appends with
 * `answers --reply`; the reviewer's reply is sent as it is added. The thread is in the order
 * its messages arrived, and is waiting for a reply while its last reviewer message has no agent
 * message after it.
 */
export interface Message {
  /**
   * Made where the message is written (the page, or the CLI's reply) and never changed, so a save
   * sent twice adds it once.
   */
  id: string
  from: 'agent' | 'reviewer'
  text: string
  at: string
  /** Reviewer messages: when it went to the agent. */
  sent?: string
  /** Agent messages: the document revision it was sent on. A later revision settles a reopen it answered. */
  revision?: number | undefined
  /** Agent messages: what the agent did about it. */
  action?: 'answered' | 'revised' | 'declined' | undefined
  /** Agent messages: the model and the harness it ran in. The page signs the message with them. */
  by?: { model?: string | undefined; harness?: string | undefined } | undefined
  /** Who wrote the message. */
  who?: Who | undefined
}

/** An answer the reviewer later replaced, kept in the order given. */
export interface PastChoice {
  selected: string[]
  note?: string | undefined
  ask?: string | undefined
  at: string
  revision?: number | undefined
  who?: Who | undefined
}

/**
 * A reader's state for a checklist item, set on the page. `from` is the state the document held
 * when the reader set it (the server fills it in): the entry shows on the page while the document
 * still holds `from`, and gives way once the agent writes any other state.
 */
export interface StateCheck {
  state: string
  from: string
  at: string
  who?: Who | undefined
  /** Earlier states readers set, oldest first. */
  history?: Omit<StateCheck, 'history'>[]
}

/** The reviewer's answer to one question. */
export interface Choice {
  selected: string[]
  note?: string
  at: string
  /** The question's hash when this answer was given; a later edit to the question shows the answer as out of date. */
  hash?: string
  /** The document revision when this answer was given. */
  revision?: number
  /** Earlier answers, oldest first. The server keeps them; an answer saved moments before in the same revision is replaced instead. */
  history?: PastChoice[]
  /**
   * The reviewer asked back instead of choosing: what is missing, or what they need to know.
   * The question stays open until the agent replies and the reviewer chooses.
   */
  ask?: string
  /** When the ask, or the note beside a chosen option, went to the agent. */
  sent?: string
  replies?: Message[]
  /** Seen marks of the thread, as on a Comment. */
  reviewerAck?: string
  agentAck?: string
  /** The reviewer reopened this question. Later answers keep it until the agent settles it. */
  reopened?: Reopened
  /**
   * The page load (tab) that gave this answer. The server keeps an answer another tab replaces in
   * history, however recent.
   */
  tab?: string
  /** Who gave this answer, ask or note. */
  who?: Who | undefined
}

/**
 * A reviewer's reopen of a question they had answered or the agent had closed. The answer it
 * cleared is kept in `history`. It awaits the agent until an agent message lands after `at`, and
 * holds until the agent settles it (`reopenHolds` in lifecycle.ts); the server then drops it.
 */
export interface Reopened {
  at: string
  /** The document revision it was made on. */
  revision?: number | undefined
  /** The question was closed: the reopen overrides `status: closed` while it holds. */
  closed?: boolean
  /** The closed question's resolution when it was reopened. */
  resolution?: string | undefined
  /** The `at` of the answer this reopen cleared, as kept in `history`. Set by the server. */
  cleared?: string | undefined
}

/** The verdicts an answers file can hold, as `Answers.verdict` describes them. */
export const VERDICTS = ['reviewing', 'changes-requested', 'approved'] as const
export type Verdict = (typeof VERDICTS)[number]

/** Whether `v` is one of the {@link VERDICTS}. */
export function isVerdict(v: unknown): v is Verdict {
  return (VERDICTS as readonly unknown[]).includes(v)
}

/**
 * The answers file `<doc>.answers.json`. The page saves it through the server (or as a
 * download), the agent's replies land in it, and the agent reads it to continue. Keyed by node
 * ids, so it survives a regenerated page. While a server runs it makes every write and stamps
 * the times (lib/answers-file.ts, lib/lifecycle.ts `recordAnswers`).
 */
export interface Answers {
  doc: string
  updated: string
  /**
   * `reviewing` (no verdict yet) until the reviewer finishes the round. `approved` requires
   * every question answered; the page enforces it. The agent's `--new-round` returns it to
   * `reviewing` when it revises the document.
   */
  verdict: Verdict
  /** When the verdict was given. Absent while reviewing. */
  finished?: string
  /** The reviewer's text on the whole document, given with the verdict. */
  summary?: string
  /**
   * The ids of the `blocking` questions with no current answer (open, asked back or out of date)
   * when the verdict was given. Stored with the verdict and cleared with it; absent when there
   * were none.
   */
  blocking?: string[]
  comments: Comment[]
  choices: Record<string, Choice>
  /**
   * Question id → the hash of the version the reviewer last answered or looked at. A question whose
   * current hash differs shows as changed since they last looked.
   */
  seen?: Record<string, string>
  /**
   * Agent message id → when the reviewer first saw it (stamped by the server). An agent reply
   * whose id is missing here is new to the reviewer. Marks are only added, never removed.
   */
  seenReplies?: Record<string, string>
  /** When the agent last read the answers with `answers --mark-read`. Later answers are new. */
  agentReadAt?: string
  /**
   * When the agent last ran `answers --new-round`. A verdict finished before it belongs to an
   * earlier round. A reviewer's reopen of one question is `choices[id].reopened`.
   */
  roundStartedAt?: string
  /** Checklist item id → the state a reader set on the page (lib/checks.ts); a keepable item's id → keep, drop or unset (lib/keep.ts). */
  checks?: Record<string, StateCheck>
}

/** A document id: lowercase letters, digits and hyphens, the stem of `<id>.json`. */
export const DOC_ID = /^[a-z0-9][a-z0-9-]*$/

/**
 * Whether a file name in a folder can be a document: `<id>.json`, not `<id>.answers.json`, with a
 * valid id. The server also checks the content (`isDocPath` in commands/serve.ts).
 */
export function isDocFile(name: string): boolean {
  return name.endsWith('.json') && !name.endsWith('.answers.json') && DOC_ID.test(name.slice(0, -5))
}

/** An answers object with no comments or choices and the verdict `reviewing`. */
export function emptyAnswers(doc: string): Answers {
  return {
    doc,
    updated: new Date(0).toISOString(),
    verdict: 'reviewing',
    comments: [],
    choices: {},
  }
}

/**
 * `map[key]` for an id-keyed map built from input (`choices`, `seen`, `seenReplies`): the key's own entry, never
 * one inherited from Object.prototype, so ids like `constructor` or `__proto__` read as absent.
 */
export function entry<T>(map: Record<string, T> | undefined, key: string): T | undefined {
  return map && Object.hasOwn(map, key) ? map[key] : undefined
}

/** A web address safe for `href` and `src`: http and https pass, anything else is undefined. */
export function webUrl(url: unknown): string | undefined {
  return typeof url === 'string' && /^https?:\/\/[^\s]/i.test(url) ? url : undefined
}

/** `value` when it is one of `allowed`, else `fallback`: an enum safe to print as a class name. */
export function oneOf<T extends string, F>(
  value: unknown,
  allowed: readonly T[],
  fallback: F,
): T | F {
  return allowed.includes(value as T) ? (value as T) : fallback
}

/** A count for display: a finite number with its thousands separators, else the escaped value. */
export function numberText(n: unknown): string {
  return typeof n === 'number' && Number.isFinite(n) ? n.toLocaleString() : escapeHtml(n)
}

/**
 * A source URI as a path from the repository root, or undefined for an absolute or home (`~`)
 * path, a URI with a scheme or a drive letter, one that climbs out of the repository, or one
 * ending in `/`, which names a folder, not a file.
 */
export function repoPath(uri: string): string | undefined {
  if (/^[/\\~]/.test(uri) || /^[a-z][a-z0-9+.-]*:/i.test(uri) || /[/\\]$/.test(uri))
    return undefined
  const rel = posix.normalize(uri.replace(/^\.\//, ''))
  return rel && rel !== '.' && !rel.split('/').includes('..') ? rel : undefined
}

/**
 * A source URI that names a file on the author's machine, as an absolute path with `/`
 * separators (a drive path as `/C:/…`): an absolute path, a Windows drive path, or a `file://`
 * URI with no host or `localhost`. Undefined for anything else: a `~` path, which a link cannot
 * resolve; a network share (`file://host/…`, `//host/…`, `\\host\…`), which a click would
 * reach over the network; and a path ending in `/`, which names a folder, not a file.
 */
export function localPath(uri: string): string | undefined {
  let path: string
  const file = /^file:\/\/(?:localhost)?(\/.*)$/i.exec(uri)
  if (file) {
    try {
      path = decodeURIComponent(file[1]!)
    } catch {
      return undefined
    }
  } else if (/^[a-z]:[\\/]/i.test(uri)) path = `/${uri}`
  else if (uri.startsWith('/')) path = uri
  else return undefined
  path = path.replaceAll('\\', '/')
  return path.startsWith('//') || path.endsWith('/') ? undefined : path
}

/** The `:12` or `:12-14` after a source's path, and its first line, from a range that passes `check`. */
function sourceLines(range: Source['range']): { lines: string; first?: number; hash: string } {
  // A range that fails `check` (lines that are not whole numbers) is dropped, not printed.
  if (!range || !wholeRange(range)) return { lines: '', hash: '' }
  const l1 = range.start.line + 1
  const l2 = Math.max(l1, range.end.line + (range.end.character > 0 ? 1 : 0))
  return {
    lines: `:${l1}${l2 !== l1 ? `-${l2}` : ''}`,
    first: l1,
    hash: `#L${l1}${l2 !== l1 ? `-L${l2}` : ''}`,
  }
}

/**
 * The links for one node's sources. A repo path shows as itself, with a served view and a GitHub
 * permalink; the page joins it with the checkout folder each reader sets, to open it in their
 * editor. An absolute path shows only its file name; the page links it as `file://` when opened
 * as a file and through the reader's editor when served (`page/preferences.ts`). Its full path is
 * in a data attribute, so it is still in the page's HTML. A path `check` rejects shows its file
 * name, unlinked. With `excerpt`, a repo source is followed by what it returns.
 */
export function sourceLinks(
  source: Source | Source[] | undefined,
  repo?: Repo,
  /** The collapsed lines of a source, printed after its links; a step shows them, a block does not. */
  excerpt?: (src: Source) => string,
): string {
  if (!source) return ''
  const list = Array.isArray(source) ? source : [source]
  const items = list.map((src) => {
    const uri = typeof src.uri === 'string' ? src.uri : ''
    const rel = repoPath(uri)
    const { lines, first, hash } = sourceLines(src.range)
    if (!rel) {
      const abs = localPath(uri)
      const name = `${escapeHtml((abs ?? uri).split(/[\\/]/).filter(Boolean).pop() || uri)}${lines}`
      return abs
        ? `<span class="src"><a class="src-abs" data-path="${escapeHtml(abs)}" data-line="${first ?? 1}">${name}</a></span>`
        : `<span class="src"><span class="src-path">${name}</span></span>`
    }
    const local = `<a class="src-local" data-rel="${escapeHtml(rel)}" data-line="${first ?? 1}">${escapeHtml(rel)}${lines}</a>`
    const url = repo && sourceUrl(repo.remote, { kind: 'blob', ref: repo.commit, path: rel })
    const gh = url
      ? ` <a class="src-gh" href="${escapeHtml(url)}${hash}" target="_blank" rel="noopener">GitHub</a>`
      : ''
    // Only a repo source has a View link. It opens through the server; the page drops it when not served.
    const view = ` <a class="src-view" href="${route('/f/')}${escapeHtml(encodePath(rel))}${hash}">View</a>`
    return `<span class="src">${local}${view}${gh}</span>${excerpt?.(src) ?? ''}`
  })
  return `<div class="sources"><span class="src-label">Source</span>${items.join('')}</div>`
}

function wholeRange(r: { start: Position; end: Position }): boolean {
  return [r.start?.line, r.start?.character, r.end?.line, r.end?.character].every(
    (n) => Number.isInteger(n) && n! >= 0,
  )
}

/**
 * The key a browser keeps a checkout folder under: the remote's host and path, so
 * `https://github.com/owner/name`, `https://github.com/owner/name.git` and `git@github.com:owner/name`
 * share one.
 */
export function repoKey(remote: string): string {
  return remote
    .trim()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//i, '')
    .replace(/^[^@/]+@([^:/]+):/, '$1/')
    .replace(/^[^@/]+@/, '')
    .replace(/\/+$/, '')
    .replace(/\.git$/, '')
    .toLowerCase()
}

/** JSON safe to embed inside a <script> element. */
export function embedJson(value: unknown): string {
  return JSON.stringify(value)
    .replaceAll('<', '\\u003c')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029')
}
