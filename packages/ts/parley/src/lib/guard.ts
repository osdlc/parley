/**
 * The shape of document JSON: each field's type, which fields are required, and which keys are
 * known. A block declares its shape once; `checkShape` walks a value against it and names the
 * field in every message, so a block's own `check` and its renderer only see the types they expect.
 * An unknown key is a warning with a "did you mean" when a known key is close.
 *
 * Every message starts with where it is: a JSON path from the document root, 0-based, with the id
 * of each item that has one, e.g. `blocks[1] (matrix mx).cells[0]` or `questions[0] (id q1)`.
 */

import type { Node } from './doc.ts'

/**
 * `string` is a non-empty string when required; `number` a finite number; `scalar` a string,
 * number or boolean; `object` any object; `any` is not checked. A key ending in `?` is optional.
 */
export type Spec =
  | 'string'
  | 'number'
  | 'boolean'
  | 'scalar'
  | 'object'
  | 'any'
  | { list: Spec }
  | { shape: Shape }
  | { either: readonly [Spec, Spec] }
  | { record: Spec }
  | { tagged: string; cases: Record<string, Shape> }

export type Shape = Record<string, Spec>

type Optional<T> = { [K in keyof T]-?: undefined extends T[K] ? K : never }[keyof T]

/**
 * The shape of `T`: one key per field, optional fields marked `?`. Declaring a shape with
 * `satisfies ShapeOf<T>` makes `tsc` fail when the shape and the type drift apart.
 */
export type ShapeOf<T> = { [K in Exclude<keyof T, Optional<T>> & string]: Spec } & {
  [K in Optional<T> & string as `${K}?`]: Spec
}

export interface ShapeResult {
  errors: string[]
  warnings: string[]
}

/** Keys an agent tends to write for another one; checked against the keys the object knows. */
const SYNONYMS: Record<string, string[]> = {
  body: ['text', 'detail'],
  content: ['text', 'detail'],
  description: ['detail', 'summary', 'purpose'],
  desc: ['detail', 'summary'],
  operations: ['ops'],
  cols: ['columns'],
  col: ['column'],
  label: ['title'],
  name: ['title'],
  steps: ['rungs'],
  question: ['prompt'],
  text: ['prompt', 'detail'],
  choices: ['options'],
  image: ['src'],
  url: ['href', 'src'],
  path: ['src'],
}

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]!
    row[0] = i
    for (let j = 1; j <= b.length; j++) {
      const here = row[j]!
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1))
      prev = here
    }
  }
  return row[b.length]!
}

/** The known key an unknown one most likely meant, if any. */
export function didYouMean(key: string, known: string[]): string | undefined {
  const k = key.toLowerCase()
  const hit = (Object.hasOwn(SYNONYMS, k) ? SYNONYMS[k]! : []).find((s) => known.includes(s))
  if (hit) return hit
  let best: { key: string; d: number } | undefined
  for (const c of known) {
    const l = c.toLowerCase()
    const d = distance(k, l)
    const close =
      (Math.min(k.length, l.length) >= 3 && (k.startsWith(l) || l.startsWith(k))) ||
      d <= (Math.max(k.length, l.length) >= 5 ? 2 : 1)
    if (close && (!best || d < best.d)) best = { key: c, d }
  }
  return best?.key
}

export const isObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v)

/** An id for a message: the string, or `?` for anything else, so a hostile value cannot throw. */
export function name(v: unknown): string {
  return typeof v === 'string' && v ? v : '?'
}

/** `base.field[i]`, with the item's id beside its index when it has one. */
export function itemAt(base: string, field: string, i: number, v: unknown): string {
  const id = isObject(v) && typeof v.id === 'string' && v.id ? ` (id ${v.id})` : ''
  return `${base ? `${base}.` : ''}${field}[${i}]${id}`
}

/** A block's place: `blocks[1] (matrix mx)`. */
export function blockAt(i: number, b: unknown): string {
  const o = isObject(b) ? b : {}
  return `blocks[${i}] (${name(o.type)} ${name(o.id)})`
}

/** `base.field`, for a nested object. */
export const fieldAt = (base: string, field: string) => (base ? `${base}.${field}` : field)

/** What `spec` accepts. `finite` names a number as finite, for a value that is NaN or infinite. */
function describe(spec: Spec, finite = false): string {
  const number = finite ? 'finite number' : 'number'
  if (typeof spec === 'string')
    return {
      string: 'a string',
      number: `a ${number}`,
      boolean: 'true or false',
      scalar: `a string, ${number} or boolean`,
      object: 'an object',
      any: 'any value',
    }[spec]
  if ('list' in spec) return 'a list'
  if ('either' in spec)
    return `${describe(spec.either[0], finite)} or ${describe(spec.either[1], finite)}`
  return 'an object'
}

function matches(v: unknown, spec: Spec): boolean {
  if (spec === 'any') return true
  if (spec === 'string') return typeof v === 'string'
  if (spec === 'number') return typeof v === 'number' && Number.isFinite(v)
  if (spec === 'boolean') return typeof v === 'boolean'
  if (spec === 'scalar')
    return (
      typeof v === 'string' ||
      typeof v === 'boolean' ||
      (typeof v === 'number' && Number.isFinite(v))
    )
  if (spec === 'object') return isObject(v)
  if ('list' in spec) return Array.isArray(v)
  if ('either' in spec) return spec.either.some((s) => matches(v, s))
  return isObject(v)
}

/** Check `value` against `shape`. `at` is where the value sits, e.g. `blocks[1] (matrix mx)`. */
export function checkShape(value: unknown, shape: Shape, at: string): ShapeResult {
  const out: ShapeResult = { errors: [], warnings: [] }
  walkShape(value, shape, at, out)
  return out
}

const prefix = (at: string) => (at ? `${at}: ` : '')

function walkShape(value: unknown, shape: Shape, at: string, out: ShapeResult) {
  if (!isObject(value)) {
    out.errors.push(`${prefix(at)}must be an object`)
    return
  }
  const known = Object.keys(shape).map((k) => k.replace(/\?$/, ''))
  const missing: string[] = []
  for (const [key, spec] of Object.entries(shape)) {
    const field = key.replace(/\?$/, '')
    const v = Object.hasOwn(value, field) ? value[field] : undefined
    if (v === undefined) {
      if (!key.endsWith('?')) missing.push(field)
      continue
    }
    walkValue(v, spec, at, field, !key.endsWith('?'), out)
  }
  // An unknown key that is a missing field misspelt is one problem: fold it into the error.
  const misspelt = new Map<string, string>()
  for (const key of Object.keys(value)) {
    if (known.includes(key)) continue
    const guess = didYouMean(key, known)
    if (guess && missing.includes(guess) && !misspelt.has(guess)) {
      misspelt.set(guess, key)
      continue
    }
    out.warnings.push(
      `${prefix(at)}unknown field \`${key}\`; ${guess ? `did you mean \`${guess}\`?` : `known fields: ${known.join(', ')}`}`,
    )
  }
  for (const field of missing) {
    const found = misspelt.get(field)
    out.errors.push(
      `${prefix(at)}\`${field}\` is required${found ? `; found \`${found}\`, rename it to \`${field}\`` : ''}`,
    )
  }
}

/** The shape an object in a list or an either takes, if any. */
function shapeOf(v: unknown, spec: Spec): Shape | undefined {
  if (typeof spec !== 'object') return undefined
  if ('shape' in spec) return spec.shape
  if ('either' in spec) {
    const s = spec.either.find((x) => matches(v, x))
    return s ? shapeOf(v, s) : undefined
  }
  return undefined
}

function walkValue(
  v: unknown,
  spec: Spec,
  at: string,
  field: string,
  required: boolean,
  out: ShapeResult,
) {
  if (!matches(v, spec)) {
    const nonFinite = typeof v === 'number' && !Number.isFinite(v)
    out.errors.push(`${prefix(at)}\`${field}\` must be ${describe(spec, nonFinite)}`)
    return
  }
  if (spec === 'string') {
    if (required && !(v as string).trim()) out.errors.push(`${prefix(at)}\`${field}\` is required`)
    return
  }
  if (typeof spec === 'string') return
  if ('list' in spec) {
    ;(v as unknown[]).forEach((x, i) => {
      const shape = isObject(x) ? shapeOf(x, spec.list) : undefined
      if (shape) walkShape(x, shape, itemAt(at, field, i, x), out)
      else walkValue(x, spec.list, at, `${field}[${i}]`, true, out)
    })
    return
  }
  if ('either' in spec) {
    const s = spec.either.find((x) => matches(v, x))!
    const shape = shapeOf(v, s)
    if (shape) walkShape(v, shape, fieldAt(at, field), out)
    else walkValue(v, s, at, field, required, out)
    return
  }
  if ('record' in spec) {
    for (const [k, x] of Object.entries(v as Record<string, unknown>))
      walkValue(x, spec.record, at, `${field}.${k}`, true, out)
    return
  }
  if ('tagged' in spec) {
    const o = v as Record<string, unknown>
    const tag = o[spec.tagged]
    const cases = Object.keys(spec.cases)
    const shape =
      typeof tag === 'string' && Object.hasOwn(spec.cases, tag) ? spec.cases[tag] : undefined
    if (!shape) {
      out.errors.push(
        `${prefix(fieldAt(at, field))}\`${spec.tagged}\` must be one of ${cases.join(', ')}`,
      )
      return
    }
    walkShape(v, { [spec.tagged]: 'string', ...shape }, fieldAt(at, field), out)
    return
  }
  walkShape(v, spec.shape, fieldAt(at, field), out)
}

/** A list of objects of `shape`. */
export const listOf = (shape: Shape): Spec => ({ list: { shape } })

/** The fields every node carries. */
export const NODE = { id: 'string', 'source?': 'any' } satisfies ShapeOf<Node>
