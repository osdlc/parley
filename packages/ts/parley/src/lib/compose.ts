/**
 * Compose a document's blocks into one page, and check a document as a whole:
 * every block type known, every id unique across blocks, every question about
 * a node that exists.
 */
import { BLOCK_TYPES, blockCss, blockModule } from '../blocks/index.ts'
import type { Block, BlockBase } from '../blocks/types.ts'
import type { DocMeta, Media, Question, Repo, Section, Source } from './doc.ts'
import { excerptHtml, type FileAt, nestedSources } from './excerpt.ts'

/**
 * Control and text-direction characters, which no source path should hold: a newline breaks the
 * markdown export, and a direction override disguises the name.
 */
const CONTROL =
  // oxlint-disable-next-line no-control-regex -- matching them is the point
  /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff]/
import { checklistItems } from './checks.ts'
import {
  escapeHtml,
  localPath,
  PAGE_LAYOUTS,
  QUESTION_PRIORITIES,
  repoPath,
  sourceLinks,
  webUrl,
} from './doc.ts'
import type { ShapeOf } from './guard.ts'
import { blockAt, checkShape, fieldAt, isObject, itemAt, name } from './guard.ts'
import { keepables, keepOn } from './keep.ts'
import { renderMarkdown } from './markdown.ts'
import { MD_CSS, MD_SECTION, type MdSectionBlock, renderMdSection } from './md-doc.ts'
import { withDetail } from './page/detail.ts'
import { withBase } from './prose-kit.ts'
import { checkMedia, shots, stories } from './media.ts'
import { ASK_VALUE, OPTION, QUESTION } from './question.ts'
import type { Page, PlacedQuestion } from './shell.ts'
import { renderPage } from './shell.ts'

/** A review document: its metadata, and the blocks the page shows in order. */
export interface ParleyDoc extends DocMeta {
  blocks: Block[]
}

/** What `renderDoc` and `compose` take beside the document. */
export interface RenderOptions {
  /** Replaces the document's `storybook` for stories that name none of their own (`serve --storybook`). */
  storybook?: string | undefined
  /** When the document file was last written; the header shows it. A static page has none. */
  updated?: Date | undefined
  /** Reads a repo file at a commit, so a step's source shows its lines. No reader, no excerpts. */
  fileAt?: FileAt | undefined
  /** The server's program file and whether a newer build replaced it on disk; About shows them. */
  server?: Page['server']
  /** The id of the folder its server serves. A page that has it is a server's, also while none answers. */
  folder?: string | undefined
  /** The answers file as parsed, embedded for a static copy to show; a served page has none. */
  answers?: unknown
  /**
   * The page has no server, wherever it is opened (a page the browser library renders): it never
   * calls one, keeps the answers in the browser, and Export gives them as the answers file.
   */
  static?: boolean | undefined
  /**
   * The path the server is mounted under (\`createHandler\`'s \`base\`), such as \`/parley\`. The page's
   * calls and links to the server's routes go under it. Unset for a server at \`/\`.
   */
  base?: string | undefined
}

/** The document as rendered: the `storybook` override applied. */
function effective(doc: ParleyDoc, opts: RenderOptions = {}): ParleyDoc {
  return opts.storybook ? { ...doc, storybook: opts.storybook } : doc
}

/**
 * The document as a `Page`: its parts before `renderDoc` joins them into HTML.
 *
 * @experimental
 */
export function compose(source: ParleyDoc, links?: Page['links'], opts: RenderOptions = {}): Page {
  return withBase(opts.base, () => composeAt(source, links, opts))
}

function composeAt(source: ParleyDoc, links: Page['links'], opts: RenderOptions): Page {
  const doc = effective(source, opts)
  const ctx = { doc }
  // One git process for every file the steps point at, before the blocks render.
  if (opts.fileAt?.prefetch && doc.repo)
    opts.fileAt.prefetch(
      doc.repo.commit,
      doc.blocks.flatMap((b) => {
        const { source: _own, ...rest } = b as unknown as Record<string, unknown>
        return nestedSources(rest, '').flatMap(({ src }) => repoPath(src.uri) ?? [])
      }),
    )
  const lefts: string[] = []
  const nav: Section[] = []
  let titles: Record<string, string> = {}
  let within: Record<string, string> = {}
  const excerpt =
    opts.fileAt && doc.repo
      ? (src: Source) => excerptHtml(src, doc.repo!.commit, opts.fileAt, doc.repo!.remote)
      : undefined
  const foot = (s: Section) => sourceLinks(s.source, doc.repo, excerpt)
  for (const b of doc.blocks) {
    // A markdown file's section (document mode) is not a block type a document can use.
    const md = (b.type as string) === MD_SECTION
    const mod = md ? undefined : blockModule(b.type)
    if (!mod && !md) throw new Error(`block ${b.id}: unknown type "${b.type}"`)
    const out = mod ? mod.render(b, ctx) : renderMdSection(b as unknown as MdSectionBlock)
    // A heading block, or a markdown section, is its own title.
    const title =
      b.title && b.type !== 'heading' && !md
        ? `<div class="block-title">${escapeHtml(b.title)}</div>`
        : ''
    lefts.push(
      `<section class="block${b.type === 'heading' ? ' heading-block' : md ? ' md-block' : ''}" id="block-${escapeHtml(b.id)}" data-block="${escapeHtml(b.id)}">${title}${sourceLinks(b.source, doc.repo)}${withDetail(out.left, out.sections, foot)}</section>`,
    )
    // An untitled block goes by its own section's title (a prose block's first words), else its type.
    const label = b.title ?? (out.sections.find((s) => s.id === b.id)?.title || b.type)
    nav.push(...out.sections.map((sec) => ({ ...sec, block: label, blockId: b.id })))
    titles = { ...titles, ...out.titles }
    within = { ...within, ...out.within }
  }
  const questions = placeQuestions(doc, nav, within)
  return {
    meta: doc,
    updated: opts.updated ? when(opts.updated) : undefined,
    updatedIso: opts.updated?.toISOString(),
    // Something to look at beside the reading: questions to answer, or a diff's findings.
    details:
      questions.length > 0 ||
      doc.blocks.some((b) => b.type === 'diff' && (b.findings?.length ?? 0) > 0),
    left: lefts.join('\n'),
    css:
      blockCss(doc.blocks) +
        (doc.blocks.some((b) => (b.type as string) === MD_SECTION) ? MD_CSS : '') || undefined,
    nav,
    titles,
    within,
    links,
    questions,
    server: opts.server,
    ...(keepOn(doc) ? { keep: keepables(doc).map((k) => k.id) } : {}),
    ...(opts.answers !== undefined ? { seed: opts.answers } : {}),
    ...(opts.static ? { static: true } : {}),
    ...(opts.base ? { base: opts.base } : {}),
    ...(opts.folder ? { folder: opts.folder } : {}),
  }
}

/**
 * A time as the header shows it before the page's script runs, e.g. `18 Oct, 14:02 UTC` under
 * node. The separator before the hour comes from the runtime's ICU data. The zone is named so the
 * text is never read as the reader's clock; the page then replaces it with the reader's own time
 * from the ISO stamp.
 */
const when = (d: Date) =>
  `${d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })} UTC`

/**
 * Where each question is linked from, in reading order: a question block's questions in the
 * centre at the block's position; a document question with `about` from that item's Threads
 * section; the rest from nowhere but the Questions tab and the meter. Every form is in the
 * Questions tab. `section` is the item the contents tree counts the question under.
 */
export function placeQuestions(
  doc: ParleyDoc,
  nav: Section[],
  within: Record<string, string> = {},
): PlacedQuestion[] {
  const sectionIds = new Set(nav.map((s) => s.id))
  // A node inside a section (a table's column) resolves to the section its block says lists it.
  const sectionOf = (id: string) =>
    sectionIds.has(id) ? id : Object.hasOwn(within, id) ? within[id] : undefined
  const placed: PlacedQuestion[] = []
  for (const b of doc.blocks) {
    const mod = blockModule(b.type)
    for (const q of mod?.questions?.(b) ?? []) placed.push({ q, place: 'center', section: b.id })
  }
  for (const q of doc.questions ?? []) {
    const section = q.about ? sectionOf(q.about) : undefined
    placed.push(section ? { q, place: 'section', section } : { q, place: 'end' })
  }
  return placed
}

/**
 * The document as one self-contained HTML page. With `{ static: true }` the page never calls a
 * server and keeps the reviewer's answers in the browser.
 */
export function renderDoc(doc: ParleyDoc, links?: Page['links'], opts: RenderOptions = {}): string {
  return withBase(opts.base, () => renderPage(compose(doc, links, opts)))
}

const ID = /^[a-z0-9][a-z0-9-]*$/

/** The kinds of question, and its statuses. */
export const QUESTION_KINDS = ['single', 'multi', 'text'] as const
export const QUESTION_STATUSES = ['open', 'closed'] as const

/** A document's own fields. Its questions and blocks are checked one by one, below. */
export const DOC = {
  id: 'string',
  title: 'string',
  'summary?': 'string',
  created: 'string',
  'author?': {
    shape: {
      'agent?': 'string',
      'model?': 'string',
      'harness?': 'string',
      'session?': 'string',
    } satisfies ShapeOf<NonNullable<DocMeta['author']>>,
  },
  'repo?': {
    shape: { remote: 'string', commit: 'string' } satisfies ShapeOf<Repo>,
  },
  'questions?': { list: 'object' },
  'revision?': 'number',
  'storybook?': 'string',
  'storybookStart?': 'string',
  'keep?': 'boolean',
  'layout?': 'string',
  blocks: { list: 'object' },
} satisfies ShapeOf<ParleyDoc>

/** The fields every block has, beside its type's own `shape`. */
export const BLOCK = {
  id: 'string',
  type: 'string',
  'title?': 'string',
  'source?': 'any',
} satisfies ShapeOf<BlockBase>

/** An id a CLI address or a page link cannot name reliably: whitespace, or one of `# [ ] : =`. */
export const AWKWARD_ID = /[\s#[\]:=]/

export interface Report {
  errors: string[]
  warnings: string[]
}

/** A block's report, and whether its shape matched (so its ids and questions can be read). */
export interface BlockReport extends Report {
  shaped: boolean
}

const messageOf = (e: unknown) =>
  e instanceof Error && /UTF-16/.test(e.message)
    ? 'a string holds an unpaired UTF-16 surrogate'
    : e instanceof Error
      ? e.message
      : String(e)

/** Whether a question block holds a question or option the question shapes reject. */
function questionsInvalid(b: Block, at: string): boolean {
  const qs = (b as { questions?: unknown }).questions
  return (Array.isArray(qs) ? qs : []).some(
    (q, j) =>
      !isObject(q) ||
      checkShape(q, QUESTION, itemAt(at, 'questions', j, q)).errors.length > 0 ||
      (Array.isArray(q.options) ? q.options : []).some(
        (o) => !isObject(o) || checkShape(o, OPTION, '').errors.length > 0,
      ),
  )
}

/** Where each `id` sits inside a block, in document order, for messages about duplicate ids. */
function idPaths(block: Record<string, unknown>, at: string): Map<string, string[]> {
  const out = new Map<string, string[]>()
  const visit = (o: Record<string, unknown>, path: string) => {
    for (const [k, v] of Object.entries(o)) {
      if (k === 'questions') continue
      if (Array.isArray(v))
        v.forEach((x, i) => {
          if (!isObject(x)) return
          const p = itemAt(path, k, i, x)
          if (typeof x.id === 'string') out.set(x.id, [...(out.get(x.id) ?? []), p])
          visit(x, p)
        })
      else if (isObject(v)) visit(v, fieldAt(path, k))
    }
  }
  visit(block, at)
  return out
}

/**
 * One block's problems: its shape first, then, once the shape matches, the block's own `check`,
 * then a render to HTML and markdown, so a block that passes always draws. `at` is the block's place
 * in the document, which starts every message.
 */
export function checkBlock(
  b: Block,
  doc: DocMeta = {} as DocMeta,
  at = `${name(b.type)} ${name(b.id)}`,
  draw = true,
): BlockReport {
  const mod = blockModule(b.type)
  if (!mod)
    return {
      errors: [`${at}: unknown type "${name(b.type)}"; use one of: ${BLOCK_TYPES.join(', ')}`],
      warnings: [],
      shaped: false,
    }
  const shape = checkShape(b, { ...BLOCK, ...mod.shape }, at)
  if (shape.errors.length) return { ...shape, shaped: false }
  const errors = mod.check(b, at, { doc })
  const warnings = [...shape.warnings, ...(errors.length ? [] : (mod.warn?.(b, at, { doc }) ?? []))]
  // `draw` is false when the caller already reported a field error the render would trip on.
  if (draw && !errors.length)
    try {
      mod.render(b, { doc })
      mod.markdown(b, { doc })
    } catch (e) {
      errors.push(`${at}: cannot be drawn: ${messageOf(e)}`)
    }
  return { errors, warnings, shaped: true }
}

/** The errors `inspectDoc` finds. */
export function checkDoc(doc: ParleyDoc, fileStem?: string): string[] {
  return inspectDoc(doc, fileStem).errors
}

export interface Located {
  q: Question
  /** The question's place in the document: `questions[0] (id q1)`. */
  at: string
}

/** Every question that is an object, with its place: the document's own, then each question block's. */
export function locatedQuestions(doc: unknown): Located[] {
  if (!isObject(doc)) return []
  const out: Located[] = []
  const list = (v: unknown) => (Array.isArray(v) ? v : [])
  list(doc.questions).forEach((q, i) => {
    if (isObject(q)) out.push({ q: q as unknown as Question, at: itemAt('', 'questions', i, q) })
  })
  list(doc.blocks).forEach((b, i) => {
    if (!isObject(b) || b.type !== 'question') return
    list(b.questions).forEach((q, j) => {
      if (isObject(q))
        out.push({ q: q as unknown as Question, at: itemAt(blockAt(i, b), 'questions', j, q) })
    })
  })
  return out
}

/**
 * Everything `check` finds in a document short of the disk: errors, which fail it, and warnings,
 * which do not. Never throws, whatever the JSON holds; a document with no errors renders.
 */
export function inspectDoc(doc: unknown, fileStem?: string): Report {
  if (!isObject(doc))
    return {
      errors: ['the document must be a JSON object with id, title, created and blocks'],
      warnings: [],
    }
  const d = doc as unknown as ParleyDoc
  const { errors, warnings } = checkShape(doc, DOC, '')
  if (typeof d.id === 'string' && d.id) {
    if (!ID.test(d.id))
      errors.push(`\`id\` "${d.id}" must be lowercase letters, digits and hyphens`)
    if (fileStem && d.id !== fileStem)
      errors.push(`\`id\` "${d.id}" must match the file name "${fileStem}"`)
  }
  if (Array.isArray(d.blocks) && !d.blocks.length) errors.push('`blocks` must be a non-empty list')
  if (typeof d.revision === 'number' && !(Number.isInteger(d.revision) && d.revision >= 1))
    errors.push('`revision` must be a positive integer')
  if (typeof d.storybook === 'string' && !webUrl(d.storybook))
    errors.push('`storybook` must be an http(s) URL')
  if (typeof d.layout === 'string' && !(PAGE_LAYOUTS as readonly string[]).includes(d.layout))
    errors.push('`layout` must be linear or canvas')
  if (isObject(d.repo)) {
    if (typeof d.repo.remote === 'string' && !webUrl(d.repo.remote))
      errors.push('`repo.remote` must be an http(s) URL')
    if (typeof d.repo.commit === 'string' && !/^[0-9a-f]{7,40}$/.test(d.repo.commit))
      errors.push('`repo.commit` must be a commit sha')
  }
  const blocks = (Array.isArray(d.blocks) ? d.blocks : []) as unknown[]
  blocks.forEach((b, i) => {
    if (isObject(b)) errors.push(...checkSources(b, blockAt(i, b)))
  })
  if (keepOn(d)) {
    const items = checklistItems(d)
    for (const k of keepables(d))
      if (items.has(k.id))
        errors.push(
          `checklist item id "${k.id}" is also a keepable id: its state would be a Keep / Drop choice; rename one`,
        )
  }
  const ids = new Map<string, string>()
  // Ids inside a block whose shape is wrong: not checked for uniqueness, but `about` may name them.
  const loose = new Set<string>()
  // A block with a wrong shape may hold a node whose `id` is misspelt, so `about` cannot be judged.
  // Nor can it when `blocks` is missing or not a list: the nodes are unknown.
  let unshaped = !Array.isArray(d.blocks)
  // A missing id is the shape's to report. `paths` locates ids inside the current block; each
  // call for an id takes the next place it sits, falling back to the block.
  let paths = new Map<string, string[]>()
  const taken = new Map<string, number>()
  const inBlock = (id: string, fallback: string) => {
    const n = taken.get(id) ?? 0
    taken.set(id, n + 1)
    return paths.get(id)?.[n] ?? fallback
  }
  const node = (id: unknown, where: string) => {
    if (typeof id !== 'string' || !id) return
    // Ids key objects on the page and in the answers file; these names also exist on every object.
    if (id in Object.prototype)
      errors.push(
        `${where}: id "${id}" is reserved (it is a property of every object); pick another`,
      )
    const first = ids.get(id)
    if (first !== undefined) errors.push(`${where}: id "${id}" is already used at ${first}`)
    else ids.set(id, where)
    awkward(id, where)
  }
  const awkward = (id: unknown, where: string) => {
    if (typeof id === 'string' && AWKWARD_ID.test(id))
      warnings.push(
        `${where}: id ${JSON.stringify(id)} holds whitespace or one of # [ ] : =, which break CLI addresses and links`,
      )
  }
  const blockQuestions = new Set<Question>()
  blocks.forEach((raw, i) => {
    if (!isObject(raw)) return
    const b = raw as unknown as Block
    const at = blockAt(i, b)
    paths = idPaths(raw, at)
    taken.clear()
    node(b.id, at)
    const draw =
      !checkSources(raw, at).length && !(b.type === 'question' && questionsInvalid(b, at))
    const r = checkBlock(b, d, at, draw)
    errors.push(...r.errors)
    warnings.push(...r.warnings)
    const mod = blockModule(b.type)
    if (!mod || !r.shaped) {
      collectIds(b, loose)
      unshaped = true
      return
    }
    ;(mod.questions?.(b) ?? []).forEach((q, j) => {
      node(q.id, itemAt(at, 'questions', j, q))
      blockQuestions.add(q)
    })
    // A one-section block (prose) may name its section after itself.
    for (const s of safeSections(mod, b, d)) if (s.id !== b.id) node(s.id, inBlock(s.id, at))
    for (const id of mod.nodeIds?.(b, { doc: d }) ?? []) node(id, inBlock(id, at))
  })
  const located = locatedQuestions(d)
  for (const { q, at } of located) if (!blockQuestions.has(q)) node(q.id, at)
  for (const { q, at } of located) {
    // A question in a block whose shape failed is reported by that block.
    if (!blockQuestions.has(q) && at.startsWith('blocks[')) continue
    const top = checkShape(q, QUESTION, at)
    // A non-object option is `top`'s to report.
    const options = (Array.isArray(q.options) ? q.options : []).flatMap((o, k) => {
      if (!isObject(o)) return []
      const where = itemAt(at, 'options', k, o)
      awkward(o.id, where)
      return [checkShape(o, OPTION, where)]
    })
    for (const r of [top, ...options]) {
      errors.push(...r.errors)
      warnings.push(...r.warnings)
    }
    // A question's own checks read only its own fields, so they run when only an option failed.
    if (!top.errors.length)
      errors.push(
        ...checkQuestion(
          q,
          at,
          ids,
          loose,
          unshaped,
          options.every((r) => !r.errors.length),
          (id) => columnsNamed(d, ids, id),
        ),
      )
  }
  warnings.push(...warnDoc(d))
  if (!errors.length)
    try {
      const page = compose(d)
      renderPage(page)
      renderMarkdown(d)
      warnings.push(...placementWarnings(d, page, located))
    } catch (e) {
      errors.push(`the page cannot be drawn: ${messageOf(e)}`)
    }
  return { errors, warnings }
}

/** Every string `id` anywhere inside `value`. */
function collectIds(value: unknown, into: Set<string>) {
  if (Array.isArray(value)) return value.forEach((v) => collectIds(v, into))
  if (!isObject(value)) return
  if (typeof value.id === 'string') into.add(value.id)
  for (const v of Object.values(value)) collectIds(v, into)
}

/**
 * A question whose `about` names an item with no Threads section of its own (a block with
 * several sections, a plan phase) has no link beside that item. Say so, and name
 * the sections of that block it could hang on instead.
 */
export function placementWarnings(
  doc: ParleyDoc,
  page: Page,
  located: Located[] = locatedQuestions(doc),
): string[] {
  const where = new Map(located.map(({ q, at }) => [q, at]))
  const out: string[] = []
  // Which block owns each id beyond its sections, built once and only when a question needs it.
  let owners: Map<string, Block> | undefined
  const ownerOf = (id: string) => {
    if (!owners) {
      owners = new Map()
      for (const b of doc.blocks) {
        owners.set(b.id, b)
        for (const x of ownedIds(b, doc)) if (!owners.has(x)) owners.set(x, b)
      }
    }
    return owners.get(id)
  }
  for (const { q, place } of page.questions) {
    if (place !== 'end' || !q.about) continue
    const owner = ownerOf(q.about)
    if (!owner) continue
    const ids = page.nav.filter((s) => s.blockId === owner.id).map((s) => s.id)
    const what =
      owner.id === q.about
        ? `is a block${ids.length > 1 ? ' with several sections' : ''}`
        : `is inside ${owner.type} ${owner.id} and has no section of its own`
    const names = ids.length > 8 ? [...ids.slice(0, 8), '…'] : ids
    out.push(
      `${where.get(q) ?? `question ${name(q.id)}`}: \`about\` "${q.about}" ${what}; nothing beside it will link to the question. Name one of: ${names.join(', ')}`,
    )
  }
  return out
}

/**
 * Every id `check` holds unique for one block whose shape matches: its sections, nodes, titled
 * inner nodes and questions. Undefined for an unknown type or a block that cannot be drawn.
 */
export function itemIds(b: Block, doc: ParleyDoc): Set<string> | undefined {
  const mod = blockModule(b.type)
  if (!mod) return undefined
  try {
    return new Set([...mod.render(b, { doc }).sections.map((s) => s.id), ...ownedIds(b, doc)])
  } catch {
    return undefined
  }
}

/** The ids a block holds beyond its sections: nodes, titled inner nodes and its questions. */
function ownedIds(b: Block, doc: ParleyDoc): string[] {
  const mod = blockModule(b.type)
  if (!mod) return []
  return [
    ...(mod.nodeIds?.(b, { doc }) ?? []),
    ...Object.keys(mod.render(b, { doc }).titles ?? {}),
    ...(mod.questions?.(b) ?? []).map((q) => q.id),
  ]
}

/** Every `source` on a block and the nodes it holds must be a Location: a repo or absolute path and, if present, a zero-based range. */
function checkSources(value: unknown, at: string): string[] {
  const errors: string[] = []
  const position = (pos: unknown) =>
    isObject(pos) &&
    Number.isInteger(pos.line) &&
    (pos.line as number) >= 0 &&
    Number.isInteger(pos.character) &&
    (pos.character as number) >= 0
  const visit = (o: Record<string, unknown>, at: string) => {
    if (o.source !== undefined) {
      const many = Array.isArray(o.source)
      ;(many ? (o.source as unknown[]) : [o.source]).forEach((src, j) => {
        const field = many ? `source[${j}]` : 'source'
        if (!isObject(src) || typeof src.uri !== 'string' || !src.uri)
          errors.push(`${at}: \`${field}.uri\` is required`)
        else if (CONTROL.test(src.uri))
          errors.push(
            `${at}: \`${field}.uri\` ${JSON.stringify(src.uri)} holds a control or text-direction character; write the path as plain text`,
          )
        else if (src.uri.startsWith('~'))
          errors.push(
            `${at}: \`${field}.uri\` "${src.uri}" starts with \`~\`, which a link cannot resolve; write a path from the repository root, e.g. \`src/app.ts\`, or an absolute path`,
          )
        else if (/[/\\]$/.test(src.uri))
          errors.push(
            `${at}: \`${field}.uri\` "${src.uri}" ends with \`/\`, so it names a folder; a source names a file, e.g. \`src/app.ts\``,
          )
        else if (/^(file:\/\/(?!\/|localhost\/)|[/\\]{2})/i.test(src.uri))
          errors.push(
            `${at}: \`${field}.uri\` "${src.uri}" names a network host, which a link would reach over the network; write a path from the repository root or a local absolute path`,
          )
        else if (!repoPath(src.uri) && !localPath(src.uri))
          errors.push(
            `${at}: \`${field}.uri\` "${src.uri}" must be a path from the repository root, e.g. \`src/app.ts\`, or an absolute path`,
          )
        if (!isObject(src) || src.range === undefined) return
        const r = src.range
        if (!isObject(r) || !position(r.start) || !position(r.end))
          errors.push(`${at}: \`${field}.range\` needs zero-based start and end {line, character}`)
      })
    }
    for (const [k, x] of Object.entries(o)) {
      if (k === 'source') continue
      if (Array.isArray(x)) x.forEach((y, i) => isObject(y) && visit(y, itemAt(at, k, i, y)))
      else if (isObject(x)) visit(x, fieldAt(at, k))
    }
  }
  if (isObject(value)) visit(value, at)
  return errors
}

/** Section ids without rendering the whole block when its anchors are broken. */
function safeSections(
  mod: ReturnType<typeof blockModule> & object,
  b: Block,
  doc: ParleyDoc,
): Section[] {
  try {
    return mod.render(b, { doc }).sections
  } catch {
    if (b.type === 'annotated-text')
      return b.steps.map((s) => ({ id: s.id, title: s.title, html: '' }))
    return []
  }
}

/** The tradeoffs option column ids, `<block id>.<option id>`, whose option id is `option`. */
function columnsNamed(doc: ParleyDoc, ids: Map<string, string>, option: string): string[] {
  return (Array.isArray(doc.blocks) ? doc.blocks : []).flatMap((b) =>
    isObject(b) &&
    b.type === 'tradeoffs' &&
    typeof b.id === 'string' &&
    ids.has(`${b.id}.${option}`)
      ? [`${b.id}.${option}`]
      : [],
  )
}

/**
 * A question's own checks, once its fields have the right types. `optionsOk` says every option's
 * shape matched too, so the checks on option ids and media can run.
 */
function checkQuestion(
  q: Question,
  at: string,
  ids: Map<string, string>,
  loose: Set<string>,
  aboutUnknown: boolean,
  optionsOk: boolean,
  /** Ids `about` may have meant, for one that names no node. */
  meant: (id: string) => string[] = () => [],
): string[] {
  const errors: string[] = []
  const options = q.options ?? []
  if (!(QUESTION_KINDS as readonly string[]).includes(q.kind))
    errors.push(`${at}: \`kind\` must be single, multi or text`)
  if (q.kind === 'text' && options.length) errors.push(`${at}: a text question has no \`options\``)
  if (q.kind !== 'text' && !options.length) errors.push(`${at}: needs \`options\``)
  if (optionsOk && q.recommended && !options.some((o) => o.id === q.recommended))
    errors.push(`${at}: \`recommended\` "${q.recommended}" is not an option id`)
  if (q.about && !aboutUnknown && !ids.has(q.about) && !loose.has(q.about)) {
    const near = meant(q.about)
    errors.push(
      `${at}: \`about\` "${q.about}" names no node${near.length ? `; a tradeoffs option column is named \`<block id>.<option id>\`: ${near.join(' or ')}` : ''}`,
    )
  }
  if (q.status !== undefined && !(QUESTION_STATUSES as readonly string[]).includes(q.status))
    errors.push(`${at}: \`status\` must be open or closed`)
  if (q.priority !== undefined && !(QUESTION_PRIORITIES as readonly string[]).includes(q.priority))
    errors.push(`${at}: \`priority\` must be blocking, high, normal or low`)
  if (q.group !== undefined && !q.group.trim()) errors.push(`${at}: \`group\` must be a heading`)
  errors.push(...checkMedia(q, at))
  if (!optionsOk) return errors
  const optionIds = new Set<string>()
  options.forEach((o, k) => {
    const where = itemAt(at, 'options', k, o)
    // The page's "None of these" input carries this value; an option with it would read as an ask.
    if (o.id === ASK_VALUE) errors.push(`${where}: id "${ASK_VALUE}" is reserved`)
    if (optionIds.has(o.id)) errors.push(`${where}: id "${o.id}" is used twice in this question`)
    optionIds.add(o.id)
    errors.push(...checkMedia(o, where))
  })
  return errors
}

const VERDICT = /recommend/i
const says = (v: unknown): v is string => typeof v === 'string' && VERDICT.test(v)

/**
 * Problems that do not stop the page: a recommendation written into a title, where the page cannot
 * drop it once the question closes (it belongs in `recommended`), and a resolution on an open
 * question, which the page does not show.
 */
export function warnDoc(doc: ParleyDoc): string[] {
  const out: string[] = []
  const labels = (m: Media, where: string) => {
    stories(m).forEach((s, i) => {
      if (says(s?.title))
        out.push(
          `${itemAt(where, 'stories', i, s)}: \`title\` "${s.title}" says "recommended"; use the question's \`recommended\``,
        )
    })
    shots(m).forEach((s, i) => {
      if (says(s?.caption))
        out.push(
          `${itemAt(where, 'shots', i, s)}: \`caption\` "${s.caption}" says "recommended"; use the question's \`recommended\``,
        )
    })
  }
  for (const { q, at } of locatedQuestions(doc)) {
    labels(q, at)
    if (q.resolution && q.status !== 'closed')
      out.push(`${at}: has a \`resolution\` but is not closed`)
    ;(Array.isArray(q.options) ? q.options : []).forEach((o, k) => {
      if (!isObject(o)) return
      const where = itemAt(at, 'options', k, o)
      if (says(o.title))
        out.push(`${where}: \`title\` "${o.title}" says "recommended"; use \`recommended\``)
      labels(o, where)
    })
  }
  return out
}
