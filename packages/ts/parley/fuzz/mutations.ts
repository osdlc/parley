/**
 * The document mutations the `check` and `server` fuzzers draw: the hostile values, the key
 * names, the ops that apply them and the fast-check arbitrary for a list of ops.
 *
 * An op names its target by an index into the document's paths as the document stands when the
 * op is applied, so a list of ops replays exactly and fast-check shrinks it by dropping ops and
 * lowering indexes.
 */
import * as fc from 'fast-check'

import { show } from './lib.ts'

// Hostile values: wrong types, prototype names, lone surrogates, huge numbers, markup, unsafe
// paths, objects whose `toString` and `valueOf` are not functions.
export const WRONG: readonly unknown[] = [
  undefined,
  null,
  true,
  false,
  0,
  -1,
  1.5,
  1e300,
  -0,
  '',
  ' ',
  'x',
  'X Y',
  '__proto__',
  'constructor',
  'toString',
  'hasOwnProperty',
  'valueOf',
  '\ud83d',
  '😀',
  'a'.repeat(5000),
  '<script>',
  '`|`',
  '```',
  '../x',
  '/abs',
  'http://e',
  'x/../../e',
  [],
  [null],
  [[]],
  [1],
  ['x'],
  ['constructor'],
  [{}],
  {},
  { id: 1 },
  { id: 'constructor' },
  { toString: 1 },
  { toString: 1, valueOf: 1 },
  { id: { toString: 1 } },
  { type: 'TextPositionSelector', start: 0, end: 1e9 },
  { type: 'TextPositionSelector', start: 5, end: 2 },
  { type: 'TextQuoteSelector', exact: '' },
  { type: 'constructor' },
  { table: 'x', column: 'y' },
  { to: 'nope' },
  {
    uri: 'a',
    range: { start: { line: 0, character: 0 }, end: { line: -1, character: 0 } },
  },
  { path: 5 },
  { path: { toString: 1 } },
]

// A mutation reaching the pool would make later cases depend on earlier ones, so the pool is
// frozen and a write to it throws. Ops insert clones.
function deepFreeze<T>(v: T): T {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) {
    Object.freeze(v)
    for (const x of Object.values(v)) deepFreeze(x)
  }
  return v
}
deepFreeze(WRONG)

export const KEYS: readonly string[] = [
  '__proto__',
  'constructor',
  'toString',
  'hasOwnProperty',
  'valueOf',
  'extra',
  'colum',
  'column',
  'body',
  'operations',
  'description',
  'name',
  'Id',
  'ID',
  'labels',
  'choices',
]

export type Path = (string | number)[]

export function allPaths(v: any, at: Path = [], out: Path[] = []): Path[] {
  const entries: [string | number, any][] = Array.isArray(v)
    ? v.map((x, i) => [i, x])
    : v && typeof v === 'object'
      ? Object.entries(v)
      : []
  for (const [k, x] of entries) {
    out.push([...at, k])
    allPaths(x, [...at, k], out)
  }
  return out
}

export function getAt(d: any, p: Path): any {
  let o = d
  for (const k of p) o = o?.[k]
  return o
}

export function setAt(d: any, p: Path, val: unknown): void {
  let o = d
  for (const k of p.slice(0, -1)) {
    o = o?.[k]
    if (!o || typeof o !== 'object') return
  }
  const last = p[p.length - 1]!
  if (val === undefined && !Array.isArray(o)) delete o[last]
  else o[last] = structuredClone(val)
}

/** Defines an own enumerable property, so `__proto__` stays a key rather than setting a prototype. */
export function addKey(o: any, key: string, val: unknown): void {
  Object.defineProperty(o, key, {
    value: val,
    enumerable: true,
    writable: true,
    configurable: true,
  })
}

const NEAR: Record<string, string> = {
  text: 'body',
  column: 'column',
  ops: 'operations',
  title: 'title',
  options: 'choices',
  prompt: 'question',
  src: 'image',
}

/** Near-miss spellings of a key: plural, truncated, capitalised, suffixed, a synonym. */
export function misspellings(k: string): string[] {
  return [
    ...new Set(
      [k + 's', k.slice(0, -1), k[0]!.toUpperCase() + k.slice(1), k + '_', NEAR[k]].filter(
        (x): x is string => !!x && x !== k,
      ),
    ),
  ]
}

/** One replayable change to a document. `at`, `from` and `pick` are indexes, taken modulo the list. */
export type Op =
  | { k: 'set'; at: number; value: unknown }
  | { k: 'hostile'; at: number }
  /** Adds `key`; `at: null` adds it to the document root. `mirror` copies the first value. */
  | { k: 'key'; at: number | null; key: string; value: unknown; mirror: boolean }
  | { k: 'rename'; at: number; pick: number }
  | { k: 'dup'; at: number }
  | { k: 'idref'; at: number; from: number }

const pick = <T>(xs: readonly T[], i: number): T | undefined => xs[i % xs.length]

/** Applies one op in place and says what it did; an empty string means it found nothing to change. */
export function applyOp(d: any, op: Op): string {
  const all = allPaths(d)
  const target = op.at === null ? [] : (pick(all, op.at) ?? [])
  const at = target.join('.') || '(root)'
  switch (op.k) {
    case 'set':
      setAt(d, target, op.value)
      return `${at} = ${show(op.value).slice(0, 40)}`
    case 'hostile':
      setAt(d, target, { toString: 1, valueOf: 1 })
      return `${at} = {toString:1,valueOf:1}`
    case 'key': {
      // Add the key to the object that the path names, or the nearest object above it.
      let o: any = d
      for (const k of target) {
        if (o?.[k] && typeof o[k] === 'object') o = o[k]
        else break
      }
      if (!o || typeof o !== 'object' || Array.isArray(o)) return ''
      addKey(o, op.key, op.mirror ? (Object.values(o)[0] ?? 'x') : structuredClone(op.value ?? 1))
      return `${at} + key ${op.key} = ${op.mirror ? '(first value)' : show(op.value).slice(0, 40)}`
    }
    case 'rename': {
      const o = getAt(d, target.slice(0, -1))
      const k = target[target.length - 1]
      if (!o || typeof o !== 'object' || Array.isArray(o) || typeof k !== 'string' || !(k in o))
        return ''
      const to = pick(misspellings(k), op.pick)
      if (to === undefined) return ''
      addKey(o, to, o[k])
      delete o[k]
      return `${at} renamed to ${to}`
    }
    case 'dup': {
      const o = getAt(d, target.slice(0, -1))
      if (!Array.isArray(o)) return ''
      o.push(structuredClone(o[target[target.length - 1] as number]))
      return `${at} duplicated in its list`
    }
    case 'idref': {
      const from = pick(
        all.filter((q) => q[q.length - 1] === 'id'),
        op.from,
      )
      if (!from) return ''
      setAt(d, target, getAt(d, from))
      return `${at} = value at ${from.join('.')}`
    }
  }
}

/** A copy of `base` with the ops applied in order, and a line per op that changed something. */
export function applyOps(base: any, ops: readonly Op[]): { doc: any; trail: string[] } {
  const doc = structuredClone(base)
  const trail: string[] = []
  for (const op of ops) {
    const line = applyOp(doc, op)
    if (line) trail.push(line)
  }
  return { doc, trail }
}

const index = fc.nat(9999)
const value = fc.constantFrom(...WRONG)

/** One op. The weights: mostly a wrong value in place, then added, renamed and cross-wired keys. */
export const opArb: fc.Arbitrary<Op> = fc.oneof(
  {
    weight: 6,
    arbitrary: fc.record({
      k: fc.constant('key' as const),
      at: fc.constant(null),
      key: fc.constantFrom(...KEYS),
      value,
      mirror: fc.constant(false),
    }),
  },
  {
    weight: 14,
    arbitrary: fc.record({
      k: fc.constant('key' as const),
      at: index,
      key: fc.constantFrom(...KEYS),
      value,
      mirror: fc.boolean(),
    }),
  },
  {
    weight: 8,
    arbitrary: fc.record({ k: fc.constant('rename' as const), at: index, pick: fc.nat(9) }),
  },
  { weight: 8, arbitrary: fc.record({ k: fc.constant('dup' as const), at: index }) },
  {
    weight: 8,
    arbitrary: fc.record({ k: fc.constant('idref' as const), at: index, from: index }),
  },
  { weight: 4, arbitrary: fc.record({ k: fc.constant('hostile' as const), at: index }) },
  {
    weight: 52,
    arbitrary: fc.record({ k: fc.constant('set' as const), at: index, value }),
  },
)

/** One to `max` ops. */
export const opsArb = (max: number): fc.Arbitrary<Op[]> =>
  fc.array(opArb, { minLength: 1, maxLength: max })
