/**
 * Item ids: every addressable item in a document, where it sits, and how an address resolves.
 *
 * The document, each block, each question and each item a block holds (a step, a column, a phase)
 * has an id `check` keeps unique. Derived ids join a parent id and a name with `.`: a schema column
 * `<table id>.<column name>`, a tradeoffs option column `<block id>.<option id>`, a table cell
 * `<row id>.<column id>`. An address is matched as a whole string, never split on dots, since
 * authored ids hold dots too. Where one string
 * holds an item and a field path, the longest prefix that is an item id wins and the rest, after a
 * `.`, is the field path (`orders.status.purpose`). A field path is keys joined by `.`, where
 * `[x]` picks a list entry by id, or by number when the entries have no id (`options[db].title`).
 * A data row's cell (lib/data.ts) is an item `<row id>.<column id>` at `cells.<column id>`, whether
 * the row holds a value there or not; a bare value reads as `{ value }`.
 * Across documents an address is `<doc id>#<item id>`, as in the page link.
 *
 * Pure: no file or process work. The edit ops (`doc.set`, `doc.add`, `doc.move`, `doc.del`) are
 * typed here and act on the paths this module finds.
 */
import type { ParleyDoc } from './compose.ts'
import { itemIds } from './compose.ts'
import { candidates } from './catalogue.ts'
import { isObject } from './guard.ts'
import type { Block } from '../blocks/types.ts'

/** A step in a JSON path: an object key or a list index. */
export type Step = string | number

/** One addressable thing in a document: the document, a block, a question, or an item a block holds. */
export interface Item {
  id: string
  /** `document`, `block`, `question`, or the singular of the list it sits in (`step`, `column`). */
  kind: string
  /** The block type, on a block. */
  type?: string
  /** The id of the block it sits in (a block's own id); none for the document and its questions. */
  block?: string
  /** The id of the item that holds it; none for the document. */
  parent?: string
  /** Where its object sits, from the document root. A list entry's path ends in its index. */
  path: Step[]
  /** An id the block makes up with no object of its own (a tradeoffs option column); `path` is the block's. */
  derived?: true
}

/** The items of a document, by id and by parent. */
export interface ItemIndex {
  doc: ParleyDoc
  /** In document order: the document, then each block and what it holds, then the document's questions. */
  items: Item[]
  byId: Map<string, Item>
  /** Parent id to the items it holds, in document order. */
  children: Map<string, Item[]>
}

/** `blocks[1].steps[2]`: a path as text. */
export function pathText(path: readonly Step[]): string {
  return path.map((s, i) => (typeof s === 'number' ? `[${s}]` : i ? `.${s}` : s)).join('')
}

/** The value at `path` under `root`, or undefined. */
export function valueAt(root: unknown, path: readonly Step[]): unknown {
  let v = root
  for (const s of path) {
    if (typeof s === 'number') v = Array.isArray(v) ? v[s] : undefined
    else v = isObject(v) && Object.hasOwn(v, s) ? v[s] : undefined
  }
  return v
}

const IRREGULAR: Record<string, string> = { criteria: 'criterion', axes: 'axis', indices: 'index' }

/** `steps` to `step`, `entries` to `entry`, `matches` to `match`; `status` stays. */
export function singular(key: string): string {
  if (Object.hasOwn(IRREGULAR, key)) return IRREGULAR[key]!
  if (key.endsWith('ies')) return `${key.slice(0, -3)}y`
  if (/(ss|us|ch|sh|x)es$/.test(key)) return key.slice(0, -2)
  return /[^su]s$/.test(key) ? key.slice(0, -1) : key
}

/** Every item in `doc`, with its kind, parent and path. Never throws, whatever the JSON holds. */
export function indexItems(doc: unknown): ItemIndex {
  const d = (isObject(doc) ? doc : {}) as unknown as ParleyDoc
  const items: Item[] = []
  const byId = new Map<string, Item>()
  const children = new Map<string, Item[]>()
  // The first item with an id wins; `check` reports a second as a duplicate.
  const add = (it: Item) => {
    items.push(it)
    if (!byId.has(it.id)) byId.set(it.id, it)
    if (it.parent === undefined || it.parent === it.id) return
    const kids = children.get(it.parent)
    if (kids) kids.push(it)
    else children.set(it.parent, [it])
  }
  const docId = typeof d.id === 'string' ? d.id : ''
  add({ id: docId, kind: 'document', path: [] })
  const list = (v: unknown) => (Array.isArray(v) ? v : [])
  list(d.blocks).forEach((raw, i) => {
    if (!isObject(raw) || typeof raw.id !== 'string') return
    const b = raw as unknown as Block
    const path: Step[] = ['blocks', i]
    add({ id: b.id, kind: 'block', type: String(b.type), block: b.id, parent: docId, path })
    const known = itemIds(b, d)
    const found = new Set<string>([b.id])
    const rows = new Map<string, Item>()
    walk(raw, path, b.id, b.id, known, (it) => {
      found.add(it.id)
      add(it)
      const v = valueAt(d, it.path)
      if (isObject(v) && isObject(v.cells)) rows.set(it.id, it)
    })
    for (const id of known ?? []) {
      if (found.has(id)) continue
      // A cell `<row id>.<column id>` sits at `cells.<column id>` in its row, written or not.
      let cell: Item | undefined
      for (let at = id.lastIndexOf('.'); at > 0 && !cell; at = id.lastIndexOf('.', at - 1)) {
        const row = rows.get(id.slice(0, at))
        if (row)
          cell = {
            id,
            kind: 'cell',
            block: b.id,
            parent: row.id,
            path: [...row.path, 'cells', id.slice(at + 1)],
          }
      }
      // Any other id the block names with no object of its own: addressable, at the block.
      add(cell ?? { id, kind: 'item', block: b.id, parent: b.id, path, derived: true })
    }
  })
  list(d.questions).forEach((q, i) => {
    if (isObject(q) && typeof q.id === 'string')
      add({ id: q.id, kind: 'question', parent: docId, path: ['questions', i] })
  })
  return { doc: d, items, byId, children }
}

/**
 * The items inside one block's object. An object in a list is an item when the block names its id,
 * or names `<parent>.<id>` or `<parent>.<name>` (a derived id). A block that cannot be drawn names
 * nothing, so then every object with an id is one. A question's options are fields of the
 * question, never items.
 */
function walk(
  o: Record<string, unknown>,
  path: Step[],
  parent: string,
  block: string,
  known: Set<string> | undefined,
  out: (it: Item) => void,
): void {
  for (const [k, v] of Object.entries(o)) {
    if (k === 'options' && isQuestion(o)) continue
    if (isObject(v)) {
      walk(v, [...path, k], parent, block, known, out)
      continue
    }
    if (!Array.isArray(v)) continue
    v.forEach((x, i) => {
      if (!isObject(x)) return
      const at = [...path, k, i]
      const id = itemId(x, parent, known)
      if (id)
        out({ id, kind: k === 'questions' ? 'question' : singular(k), block, parent, path: at })
      walk(x, at, id ?? parent, block, known, out)
    })
  }
}

const isQuestion = (o: Record<string, unknown>) =>
  typeof o.prompt === 'string' && typeof o.kind === 'string'

function itemId(
  x: Record<string, unknown>,
  parent: string,
  known: Set<string> | undefined,
): string | undefined {
  const own = typeof x.id === 'string' && x.id ? x.id : undefined
  if (!known) return own
  if (own && known.has(own)) return own
  for (const n of [own, typeof x.name === 'string' ? x.name : undefined])
    if (n && known.has(`${parent}.${n}`)) return `${parent}.${n}`
  return undefined
}

/** One step of a field path: a key, and the list entries it picks, in order. */
export interface FieldStep {
  key: string
  picks: string[]
}

/** Keys that reach an object's prototype; never a field. */
const UNSAFE = new Set(['__proto__', 'constructor', 'prototype'])

/** `options[db].title` as steps, or a message saying what is wrong with it. */
export function parseFieldPath(text: string): FieldStep[] | string {
  const steps: FieldStep[] = []
  const re = /([^.[\]]+)((?:\[[^\]]*\])*)(?:\.|$)/y
  let at = 0
  while (at < text.length) {
    re.lastIndex = at
    const m = re.exec(text)
    if (!m || m.index !== at)
      return `"${text}" is not a field path; write keys joined by . and [id] to pick an entry`
    const picks = [...m[2]!.matchAll(/\[([^\]]*)\]/g)].map((p) => p[1]!)
    if (picks.some((p) => !p)) return `"${text}" has an empty []`
    if (UNSAFE.has(m[1]!)) return `"${text}": "${m[1]}" is not a field`
    steps.push({ key: m[1]!, picks })
    at = re.lastIndex
    if (text[at - 1] === '.' && at === text.length) return `"${text}" ends in .`
  }
  return steps.length ? steps : 'the field path is empty'
}

/** The entry of `list` that `pick` names: by id, else by number when no entry has an id. */
function pickEntry(list: unknown[], pick: string): number {
  const byId = list.findIndex((x) => isObject(x) && x.id === pick)
  if (byId >= 0) return byId
  if (list.some((x) => isObject(x) && typeof x.id === 'string')) return -1
  return /^\d+$/.test(pick) && Number(pick) < list.length ? Number(pick) : -1
}

export type FieldResult =
  { ok: true; path: Step[]; value: unknown } | { ok: false; message: string }

/** The value a field path names under `root`, and its path from `root`. */
export function fieldAt(root: unknown, steps: readonly FieldStep[]): FieldResult {
  let v = root
  const path: Step[] = []
  for (const { key, picks } of steps) {
    if (!isObject(v) || !Object.hasOwn(v, key))
      return { ok: false, message: `no field "${pathText([...path, key])}"` }
    v = v[key]
    path.push(key)
    for (const p of picks) {
      const i = Array.isArray(v) ? pickEntry(v, p) : -1
      if (i < 0) return { ok: false, message: `no entry [${p}] in "${pathText(path)}"` }
      v = (v as unknown[])[i]
      path.push(i)
    }
  }
  return { ok: true, path, value: v }
}

/** `review#filter` to doc `review`, address `filter`; with no `#`, no doc. */
export function splitAddress(text: string): { doc?: string; address: string } {
  const at = text.indexOf('#')
  return at < 0 ? { address: text } : { doc: text.slice(0, at), address: text.slice(at + 1) }
}

export type Resolved =
  { ok: true; item: Item; field?: string } | { ok: false; message: string; candidates: string[] }

/**
 * An address in the document: an item id, or an item id, `.` and a field path. The whole string as
 * an id wins; else the longest prefix before a `.` that is an id. An address that ends in `.` after
 * an id fails. The field path is not looked up
 * here: `fieldAt` does that against the item's value.
 */
export function resolve(index: ItemIndex, address: string): Resolved {
  const whole = index.byId.get(address)
  if (whole) return { ok: true, item: whole }
  for (let at = address.lastIndexOf('.'); at > 0; at = address.lastIndexOf('.', at - 1)) {
    const item = index.byId.get(address.slice(0, at))
    // `item.` names no field; an edit must not read it as the item itself.
    if (item && at === address.length - 1)
      return {
        ok: false,
        message: `"${address}" ends in .; name a field after it`,
        candidates: [item.id],
      }
    if (item) return { ok: true, item, field: address.slice(at + 1) }
  }
  return {
    ok: false,
    message: `no item "${address}" in ${index.doc.id ?? 'the document'}`,
    candidates: candidates(address, [...index.byId.keys()]).slice(0, 3),
  }
}

/** The items whose parent is `id`, in document order. */
export function childrenOf(index: ItemIndex, id: string): Item[] {
  return index.children.get(id) ?? []
}

/** The items beside `item` in the same list of the same parent, before and after it, nearest first. */
export function siblingsOf(index: ItemIndex, item: Item): { before: Item[]; after: Item[] } {
  const list = pathText(item.path.slice(0, -1))
  const same = (item.parent === undefined ? [] : childrenOf(index, item.parent)).filter(
    (it) =>
      typeof it.path.at(-1) === 'number' &&
      pathText(it.path.slice(0, -1)) === list &&
      index.byId.get(it.id) === it,
  )
  const at = same.indexOf(item)
  if (at < 0 || typeof item.path.at(-1) !== 'number') return { before: [], after: [] }
  return { before: same.slice(0, at).reverse(), after: same.slice(at + 1) }
}

/**
 * One edit on one item, as an op carries it in lane `doc`. `item` is the
 * item's id; `path` a field path inside it; `parent` and `list` where `doc.add` puts a new entry,
 * `after` and `before` an item beside it.
 */
export type DocOp =
  | { kind: 'doc.set'; item: string; path: string; value: unknown }
  | {
      kind: 'doc.add'
      item: string
      parent: string
      list?: string
      after?: string
      before?: string
      value: Record<string, unknown>
    }
  | { kind: 'doc.move'; item: string; after?: string; before?: string; parent?: string }
  | { kind: 'doc.del'; item: string }
