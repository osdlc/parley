/**
 * Apply edit ops (`DocOp`, lib/items.ts) to a document. Pure: the caller reads and writes the file.
 *
 * Each op acts on the document the ops before it left, and names items by id. A batch is atomic:
 * the first op that cannot apply, or a result that fails `check`, rejects the whole batch and the
 * input is left as it was. Ids are permanent: `doc.set` and `doc.move` refuse a change that would
 * add, drop or rename an item id (a new column may add cells), `doc.add` needs a new id, and an
 * item the block makes up (`derived`) has no object to edit.
 */
import type { ParleyDoc } from './compose.ts'
import { inspectDoc } from './compose.ts'
import { candidates } from './catalogue.ts'
import { isObject } from './guard.ts'
import {
  type DocOp,
  fieldAt,
  indexItems,
  type Item,
  type ItemIndex,
  parseFieldPath,
  pathText,
  type Step,
  valueAt,
} from './items.ts'

/** What one applied op did. */
export interface OpResult {
  kind: DocOp['kind']
  item: string
  /** Where the item sits after the op, as `blocks[1].steps[2]`; for `doc.set`, the field's path. */
  at: string
  /** On `doc.del`: every id that went with the item, its own first. */
  removed?: string[]
}

export interface EditError {
  /** Which op failed, from 0; none when the batch as a whole fails `check`. */
  op?: number
  code: string
  message: string
  candidates?: string[]
  /** The `check` errors of the result, on `check-failed`. */
  errors?: string[]
}

/** The result of `applyOps`: the new document and what each op did, or the op that was refused. */
export type Applied =
  | { ok: true; doc: ParleyDoc; results: OpResult[]; warnings: string[] }
  | ({ ok: false } & EditError)

class Refused extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly candidates?: string[],
  ) {
    super(message)
  }
}

const KINDS = ['doc.set', 'doc.add', 'doc.move', 'doc.del']
const OPTIONAL = ['list', 'after', 'before', 'parent']

/** What is wrong with `op` as a `DocOp`, or undefined. For ops read from a file. */
export function opProblem(op: unknown): string | undefined {
  if (!isObject(op)) return 'an op must be an object'
  if (!KINDS.includes(op.kind as string)) return `"kind" must be one of ${KINDS.join(', ')}`
  if (typeof op.item !== 'string' || !op.item) return 'an op needs an "item" id'
  for (const k of OPTIONAL)
    if (op[k] !== undefined && typeof op[k] !== 'string') return `"${k}" must be a string`
  if (op.kind === 'doc.set') {
    if (typeof op.path !== 'string') return 'doc.set needs a "path"'
    if (!Object.hasOwn(op, 'value')) return 'doc.set needs a "value"'
  }
  if (op.kind === 'doc.add') {
    if (typeof op.parent !== 'string') return 'doc.add needs a "parent"'
    if (!isObject(op.value)) return 'doc.add needs a "value" object'
  }
  if (op.after !== undefined && op.before !== undefined) return 'give "after" or "before", not both'
  if (op.kind === 'doc.move' && [op.after, op.before, op.parent].every((x) => x === undefined))
    return 'doc.move needs "after", "before" or "parent"'
  return undefined
}

/**
 * `title` as an id that is new in the document and not in `taken`: lowercase words joined by `-`,
 * then `-2`, `-3` on a clash.
 */
export function newId(
  index: ItemIndex,
  title: string,
  taken: ReadonlySet<string> = new Set(),
): string | undefined {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '')
  if (!base) return undefined
  let id = base
  for (let n = 2; index.byId.has(id) || taken.has(id); n++) id = `${base}-${n}`
  return id
}

/** A warning with list positions dropped, so a moved item's old warning matches its new one. */
const placeless = (w: string) => w.replace(/\[\d+\]/g, '[]')
const UNKNOWN_FIELD = /unknown field `/

/**
 * Apply `ops` to a copy of `doc`, in order; the result must pass `check`. `doc` is not changed.
 * A field `check` does not know, new in the result, refuses the batch unless `unknownFields` (a
 * mistyped name would otherwise land in the file with only a warning).
 */
export function applyOps(
  doc: unknown,
  ops: readonly DocOp[],
  fileStem?: string,
  opts: { unknownFields?: boolean } = {},
): Applied {
  const out = structuredClone(doc) as ParleyDoc
  const results: OpResult[] = []
  for (const [i, op] of ops.entries()) {
    const problem = opProblem(op)
    if (problem) return { ok: false, op: i, code: 'bad-op', message: problem }
    try {
      results.push(applyOne(out, op))
    } catch (e) {
      if (!(e instanceof Refused)) throw e
      return {
        ok: false,
        op: i,
        code: e.code,
        message: e.message,
        ...(e.candidates?.length ? { candidates: e.candidates } : {}),
      }
    }
  }
  const { errors, warnings } = inspectDoc(out, fileStem)
  if (errors.length)
    return {
      ok: false,
      code: 'check-failed',
      message: `the result fails check: ${errors[0]}${errors.length > 1 ? ` (and ${errors.length - 1} more)` : ''}`,
      errors,
    }
  if (!opts.unknownFields) {
    const had = new Set(inspectDoc(doc, fileStem).warnings.map(placeless))
    const added = warnings.filter((w) => UNKNOWN_FIELD.test(w) && !had.has(placeless(w)))
    if (added.length)
      return {
        ok: false,
        code: 'unknown-field',
        message: `${added[0]}${added.length > 1 ? ` (and ${added.length - 1} more)` : ''}`,
        errors: added,
      }
  }
  return { ok: true, doc: out, results, warnings }
}

/** The item `id` names, refusing a derived one; `what` says what the id is for. */
function itemOf(index: ItemIndex, id: string, what = 'item'): Item {
  const it = index.byId.get(id)
  if (!it)
    throw new Refused(
      'unknown-item',
      `no ${what} "${id}" in ${index.doc.id}`,
      candidates(id, [...index.byId.keys()]).slice(0, 3),
    )
  if (it.derived)
    throw new Refused(
      'derived',
      `"${id}" is made up by ${it.block}; edit ${it.block} itself`,
      it.block ? [it.block] : [],
    )
  return it
}

/** An item that sits in a list: its list and the entry. */
function entryOf(doc: ParleyDoc, it: Item): { list: unknown[]; obj: unknown } {
  const list = valueAt(doc, it.path.slice(0, -1))
  if (typeof it.path.at(-1) !== 'number' || !Array.isArray(list))
    throw new Refused(
      'not-in-a-list',
      `"${it.id}" is ${it.path.length ? 'not in a list' : 'the document'}; it cannot move or go`,
    )
  return { list, obj: list[it.path.at(-1) as number] }
}

const ids = (index: ItemIndex) => new Set(index.items.map((it) => it.id))

/** Refuse when an op changed the set of item ids. */
function keepIds(before: Set<string>, doc: ParleyDoc, item: string): ItemIndex {
  const index = indexItems(doc)
  const after = ids(index)
  const gone = [...before].filter((id) => !after.has(id))
  // A new column gives every row a new cell; nothing can be keyed on those yet.
  const added = [...after].filter((id) => !before.has(id) && index.byId.get(id)?.kind !== 'cell')
  if (gone.length || added.length)
    throw new Refused(
      'id-permanent',
      `ids are permanent; this edit to "${item}" would ${gone.length ? `drop ${gone.join(', ')}` : ''}${gone.length && added.length ? ' and ' : ''}${added.length ? `add ${added.join(', ')}` : ''}. Remove the item and add a new one instead`,
    )
  return index
}

/**
 * The list under `parent` a new or moved entry goes in: `list` when given, else the one list that
 * holds the parent's items, else its one list of objects. On the document: `questions` for a
 * question (`prompt` set), else `blocks`.
 */
function listIn(doc: ParleyDoc, index: ItemIndex, parent: Item, value: unknown, list?: string) {
  const host = valueAt(doc, parent.path)
  if (!isObject(host)) throw new Refused('not-an-object', `"${parent.id}" holds no lists`)
  let key = list
  if (key === undefined && parent.kind === 'document')
    key = isObject(value) && typeof value.prompt === 'string' ? 'questions' : 'blocks'
  if (key === undefined) {
    const n = parent.path.length
    const held = new Set(
      (index.children.get(parent.id) ?? [])
        .filter((c) => !c.derived && c.path.length === n + 2)
        .map((c) => String(c.path[n])),
    )
    const lists = held.size
      ? [...held]
      : Object.keys(host).filter(
          (k) => Array.isArray(host[k]) && (host[k] as unknown[]).some(isObject),
        )
    if (lists.length !== 1)
      throw new Refused(
        'which-list',
        lists.length
          ? `"${parent.id}" has ${lists.length} lists (${lists.join(', ')}); name one with --list`
          : `"${parent.id}" has no list of items; name one with --list`,
        lists,
      )
    key = lists[0]!
  }
  if (host[key] === undefined) host[key] = []
  const arr = host[key]
  if (!Array.isArray(arr))
    throw new Refused('not-a-list', `"${parent.id}" field "${key}" is not a list`)
  return arr
}

/** Where `after` or `before` puts an entry: the sibling's list and the index to insert at. */
function besideOf(doc: ParleyDoc, index: ItemIndex, after?: string, before?: string) {
  const id = (after ?? before)!
  const { list, obj } = entryOf(doc, itemOf(index, id, 'sibling'))
  return { list, at: () => list.indexOf(obj) + (after !== undefined ? 1 : 0), sib: id }
}

function applyOne(doc: ParleyDoc, op: DocOp): OpResult {
  const index = indexItems(doc)
  const before = ids(index)
  if (op.kind === 'doc.set') {
    const it = itemOf(index, op.item)
    const steps = parseFieldPath(op.path)
    if (typeof steps === 'string') throw new Refused('bad-path', steps)
    const last = steps.at(-1)!
    if (last.key === 'id' && !last.picks.length)
      throw new Refused('id-permanent', `ids are permanent; "${op.item}" keeps its id`)
    let root = valueAt(doc, it.path)
    // A cell held as a bare value (or not written yet) reads as `{ value }`: setting `value`
    // replaces it, and setting another field turns it into that object.
    if (it.kind === 'cell' && !isObject(root)) {
      const cells = valueAt(doc, it.path.slice(0, -1)) as Record<string, unknown>
      const col = it.path.at(-1) as string
      if (op.path === 'value') {
        cells[col] = structuredClone(op.value)
        keepIds(before, doc, op.item)
        return { kind: op.kind, item: op.item, at: pathText(it.path) }
      }
      root = cells[col] = root === undefined ? {} : { value: root }
    }
    let path: Step[]
    if (last.picks.length) {
      const got = fieldAt(root, steps)
      if (!got.ok) throw new Refused('unknown-field', `${op.item}: ${got.message}`)
      path = got.path
    } else {
      const got = fieldAt(root, steps.slice(0, -1))
      if (!got.ok) throw new Refused('unknown-field', `${op.item}: ${got.message}`)
      if (!isObject(got.value))
        throw new Refused('unknown-field', `${op.item}: "${op.path}" is not inside an object`)
      path = [...got.path, last.key]
    }
    const host = valueAt(root, path.slice(0, -1)) as Record<string | number, unknown>
    host[path.at(-1)!] = structuredClone(op.value)
    keepIds(before, doc, op.item)
    return { kind: op.kind, item: op.item, at: pathText([...it.path, ...path]) }
  }
  if (op.kind === 'doc.add') {
    const parent = itemOf(index, op.parent, 'parent')
    if (index.byId.has(op.item))
      throw new Refused('id-taken', `"${op.item}" is already an id in ${index.doc.id}`)
    const value = structuredClone(op.value)
    if (value.id === undefined) value.id = op.item
    if (value.id !== op.item)
      throw new Refused('bad-op', `the value's id "${String(value.id)}" is not "${op.item}"`)
    let list: unknown[]
    let at: number
    if (op.after !== undefined || op.before !== undefined) {
      const b = besideOf(doc, index, op.after, op.before)
      const sib = index.byId.get(b.sib)!
      if (sib.parent !== parent.id || (op.list !== undefined && sib.path.at(-2) !== op.list))
        throw new Refused(
          'not-beside',
          `"${b.sib}" is not in ${op.list === undefined ? '' : `the ${op.list} of `}"${parent.id}"`,
        )
      list = b.list
      at = b.at()
    } else {
      list = listIn(doc, index, parent, value, op.list)
      at = list.length
    }
    list.splice(at, 0, value)
    const it = indexItems(doc).byId.get(op.item)
    if (!it || valueAt(doc, it.path) !== value)
      throw new Refused('not-an-item', `"${op.item}" is not an item where it was put; check --list`)
    return { kind: op.kind, item: op.item, at: pathText(it.path) }
  }
  const it = itemOf(index, op.item)
  const { list, obj } = entryOf(doc, it)
  if (op.kind === 'doc.del') {
    list.splice(list.indexOf(obj), 1)
    const after = ids(indexItems(doc))
    const removed = [op.item, ...[...before].filter((id) => id !== op.item && !after.has(id))]
    return { kind: op.kind, item: op.item, at: pathText(it.path), removed }
  }
  // doc.move: find the target before taking the item out, since the paths shift after.
  const target = op.parent ?? op.after ?? op.before!
  const t = itemOf(index, target, op.parent !== undefined ? 'parent' : 'sibling')
  if (it.path.every((s, i) => t.path[i] === s))
    throw new Refused('inside-itself', `"${op.item}" cannot move into or beside itself`)
  let dest: { list: unknown[]; at: () => number }
  if (op.parent !== undefined) {
    // Into the list of the same name when the new parent has one: a step stays a step.
    const key = String(it.path.at(-2))
    const host = valueAt(doc, t.path)
    const into = listIn(
      doc,
      index,
      t,
      obj,
      isObject(host) && Array.isArray(host[key]) ? key : undefined,
    )
    dest = { list: into, at: () => into.length }
  } else dest = besideOf(doc, index, op.after, op.before)
  list.splice(list.indexOf(obj), 1)
  dest.list.splice(dest.at(), 0, obj)
  const moved = keepIds(before, doc, op.item).byId.get(op.item)!
  return { kind: op.kind, item: op.item, at: pathText(moved.path) }
}
