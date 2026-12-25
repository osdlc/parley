/**
 * The cases the block gallery (`gallery.ts`) shows. Nothing here is written per block: a type's
 * cases come from the catalogue (`example`), from the blocks of that type in `examples/`, and from
 * edge cases derived from the catalogue example (empty, very long, many items, invalid). A new block
 * type with a catalogue entry gets its cases with no change here.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import type { Block } from '../src/blocks/types.ts'
import { CATALOGUE } from '../src/lib/catalogue.ts'
import { compose, inspectDoc, type ParleyDoc } from '../src/lib/compose.ts'
import { type Answers, emptyAnswers } from '../src/lib/doc.ts'
import { BLOCK_ORDER, blockFields, type BlockType } from '../src/lib/reference.ts'
import { exampleOf, exampleQuestionsOf } from '../src/lib/reference-md.ts'

export const EXAMPLES_DIR = join(import.meta.dirname, '..', 'examples')

export interface GalleryCase {
  /** Also the document id and file stem. */
  id: string
  type: BlockType
  /** What the case shows, short. */
  label: string
  /** Why it is there, one line. */
  note: string
  /** The document the page shows: the block alone, plus the questions it needs. */
  doc: ParleyDoc
  /** What the reviewer has already done on the page, for the case that shows the reviewer's view. */
  answers?: Answers
  /** What `check` reports for `doc`. A case with problems shows them and has no page. */
  problems: string[]
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

const CREATED = '2026-10-20'
const AT = '2026-10-20T10:00:00.000Z'
const REPLIED = '2026-10-20T10:04:00.000Z'
/** How many items the `many` case has. */
export const MANY = 24
/** How often the `long` case repeats its longest text. */
export const LONG = 12

/** A string that names another item or a fixed value, so repeating or blanking it breaks the block. */
const STRUCTURAL = new Set([
  'id',
  'type',
  'kind',
  'language',
  'src',
  'alt',
  'state',
  'risk',
  'about',
  'row',
  'column',
  'uri',
  'exact',
  'recommended',
  'level',
  'tone',
  'from',
  'to',
  'status',
])

/** The document around one block. `stem` is the document id. */
export function wrap(stem: string, block: Block, questions?: unknown): ParleyDoc {
  return {
    id: stem,
    title: `${block.type} · ${stem}`,
    created: CREATED,
    ...(Array.isArray(questions) && questions.length
      ? { questions: questions as ParleyDoc['questions'] }
      : {}),
    blocks: [block],
  } as ParleyDoc
}

/** The problems `check` finds in a document, without the disk. */
export const problemsOf = (doc: ParleyDoc): string[] => inspectDoc(doc, doc.id).errors

/** The top-level key of the largest non-empty list of objects: a table's rows, not its columns. */
function mainList(b: Obj): string | undefined {
  const size = (k: string) => JSON.stringify(b[k]).length
  return Object.keys(b)
    .filter((k) => k !== 'questions' && Array.isArray(b[k]) && b[k].length && b[k].every(isObj))
    .sort((a, c) => size(c) - size(a))[0]
}

/** A copy of `v` with every `id` string suffixed, so a repeated item keeps unique ids. */
function reId(v: unknown, n: number): unknown {
  if (Array.isArray(v)) return v.map((x) => reId(x, n))
  if (!isObj(v)) return v
  return Object.fromEntries(
    Object.entries(v).map(([k, x]) => [
      k,
      k === 'id' && typeof x === 'string' ? `${x}-${n}` : reId(x, n),
    ]),
  )
}

/** The block with its main list grown to {@link MANY} items. */
function many(b: Obj): Obj | undefined {
  const key = mainList(b)
  if (!key) return undefined
  const items = b[key] as unknown[]
  return {
    ...b,
    [key]: Array.from({ length: MANY }, (_, i) =>
      i < items.length ? items[i] : reId(items[i % items.length], i),
    ),
  }
}

/** Where the longest free text in `v` is: a path of keys and indexes. */
function longest(
  v: unknown,
  path: (string | number)[] = [],
): { path: (string | number)[]; len: number } | undefined {
  if (typeof v === 'string') {
    const key = path[path.length - 1]
    return typeof key === 'string' && STRUCTURAL.has(key) ? undefined : { path, len: v.length }
  }
  const kids: [string | number, unknown][] = Array.isArray(v)
    ? v.map((x, i) => [i, x])
    : isObj(v)
      ? Object.entries(v)
      : []
  let best: { path: (string | number)[]; len: number } | undefined
  for (const [k, x] of kids) {
    if (k === 'questions') continue
    const r = longest(x, [...path, k])
    if (r && (!best || r.len > best.len)) best = r
  }
  return best
}

/** The block with its longest free text repeated {@link LONG} times. */
function long(b: Obj): Obj | undefined {
  const at = longest(b)
  if (!at || !at.path.length) return undefined
  const out = structuredClone(b) as Obj
  let o: any = out
  for (const k of at.path.slice(0, -1)) o = o[k]
  const last = at.path[at.path.length - 1]!
  const text = String(o[last])
  o[last] = Array.from({ length: LONG }, () => text).join(text.includes('\n') ? '\n\n' : ' ')
  return out
}

/** The block with its lists emptied, or, with none, its free text blank. */
function empty(b: Obj): Obj {
  const out = structuredClone(b) as Obj
  const lists = Object.keys(out).filter((k) => k !== 'questions' && Array.isArray(out[k]))
  if (lists.length) for (const k of lists) out[k] = []
  else
    for (const [k, v] of Object.entries(out))
      if (typeof v === 'string' && !STRUCTURAL.has(k) && k !== 'title') out[k] = ''
  return out
}

/** The block without its first required field, so `check` rejects it. */
function invalid(type: BlockType, b: Obj): Obj | undefined {
  const field = blockFields(type).find(
    (f) => f.required && !f.path.includes('.') && !f.path.includes('['),
  )
  if (!field) return undefined
  const { [field.path]: _gone, ...rest } = b
  return rest
}

/** A comment, a reply and, with questions, a choice, on the block's first node. */
function reviewed(doc: ParleyDoc): Answers {
  const block = doc.blocks[0]!
  const node = compose(doc).nav[0]?.id ?? block.id
  const answers = emptyAnswers(doc.id)
  answers.comments.push(
    {
      id: 'c1',
      node,
      text: 'Is this the right level of detail for the reader?',
      at: AT,
      sent: AT,
      replies: [{ id: 'r1', from: 'agent', text: 'Yes; the detail opens on demand.', at: REPLIED }],
    } as Answers['comments'][number],
    { id: 'c2', node, text: 'A draft note, not sent yet.', at: AT } as Answers['comments'][number],
  )
  const q = doc.questions?.[0]
  if (q?.options?.[0])
    answers.choices[q.id] = { selected: [q.options[0].id], at: AT } as Answers['choices'][string]
  return answers
}

/** Every example document under `examples/`. */
function exampleDocs(dir: string): { stem: string; doc: ParleyDoc }[] {
  const out: { stem: string; doc: ParleyDoc }[] = []
  for (const e of readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (!e.isFile() || !e.name.endsWith('.json') || e.name.endsWith('.answers.json')) continue
    const file = join(e.parentPath, e.name)
    try {
      const doc = JSON.parse(readFileSync(file, 'utf8')) as ParleyDoc
      if (Array.isArray(doc.blocks)) out.push({ stem: e.name.slice(0, -5), doc })
    } catch {
      // not a document
    }
  }
  return out.sort((a, b) => a.stem.localeCompare(b.stem))
}

/** How many blocks of one type come from `examples/`. */
export const FROM_EXAMPLES = 2

const slug = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

/** Every case for every block type in the catalogue, in catalogue order. */
export function galleryCases(examplesDir: string = EXAMPLES_DIR): GalleryCase[] {
  const docs = exampleDocs(examplesDir)
  const cases: GalleryCase[] = []
  const add = (
    type: BlockType,
    key: string,
    label: string,
    note: string,
    block: Obj,
    questions: unknown,
    opts: { keep?: boolean; reviewed?: boolean } = {},
  ): void => {
    const id = `${slug(type)}--${slug(key)}`
    const doc = wrap(id, block as unknown as Block, questions)
    const problems = problemsOf(doc)
    if (problems.length && !opts.keep) return
    cases.push({
      id,
      type,
      label,
      note,
      doc,
      ...(opts.reviewed && !problems.length ? { answers: reviewed(doc) } : {}),
      problems,
    })
  }
  for (const type of BLOCK_ORDER) {
    if (!Object.hasOwn(CATALOGUE, type)) continue
    const base = exampleOf(type) as unknown as Obj
    const questions = exampleQuestionsOf(type)
    add(type, 'example', 'Catalogue example', 'The example `parley block` prints.', base, questions)
    add(
      type,
      'reviewed',
      'With review',
      'The same block with a comment, a reply, a draft and a choice.',
      base,
      questions,
      { reviewed: true },
    )
    let n = 0
    for (const { stem, doc } of docs) {
      for (const b of doc.blocks) {
        if (b.type !== type || n >= FROM_EXAMPLES) continue
        const block = b as unknown as Obj
        const before = cases.length
        for (const qs of [doc.questions, undefined]) {
          if (cases.length > before) break
          add(
            type,
            `${stem} ${b.id}`,
            `${stem} / ${b.id}`,
            'A block from the example documents.',
            block,
            qs,
          )
        }
        if (cases.length > before) n++
      }
    }
    const grown = many(base)
    if (grown)
      add(type, 'many', `${MANY} items`, 'The main list grown, to see scale.', grown, questions)
    const wide = long(base)
    if (wide) add(type, 'long', 'Very long text', 'The longest text repeated.', wide, questions)
    add(type, 'empty', 'Empty', 'Lists emptied, or text blank.', empty(base), questions, {
      keep: true,
    })
    const bad = invalid(type, base)
    if (bad)
      add(type, 'invalid', 'Invalid', 'A required field removed.', bad, questions, { keep: true })
  }
  return cases
}
