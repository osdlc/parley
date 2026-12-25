/**
 * The data model `table` shares with `chart`: typed columns, rows of cells keyed by column id,
 * state words mapped to tones, value formatting as plain text, sorting and the checks. No HTML
 * here, so a chart can draw from the same rows.
 *
 * A row is an item; each cell is an item `<row id>.<column id>`, present or not, at
 * `cells.<column id>` in the row (lib/items.ts).
 */
import { linkTarget } from './doc.ts'
import type { Node } from './doc.ts'
import type { Shape, ShapeOf } from './guard.ts'
import { isObject, itemAt, NODE } from './guard.ts'

export const KINDS = [
  'text',
  'number',
  'percent',
  'duration',
  'bytes',
  'delta',
  'version',
  'date',
  'link',
  'code',
  'state',
] as const
export type Kind = (typeof KINDS)[number]
export const TONES = ['ok', 'warn', 'bad', 'skip'] as const
export type Tone = (typeof TONES)[number]
export const BETTER = ['higher', 'lower', 'none'] as const
export const ORDERS = ['asc', 'desc'] as const
/** The units a `duration` and a `bytes` column take; the first is the default. */
export const UNITS: Partial<Record<Kind, readonly string[]>> = {
  duration: ['s', 'ms', 'min', 'h'],
  bytes: ['B', 'kB', 'MB', 'GB'],
}
/** Words a `state` column takes with no `states` map. */
export const STATE_WORDS: Record<string, Tone> = {
  ok: 'ok',
  pass: 'ok',
  valid: 'ok',
  warn: 'warn',
  bad: 'bad',
  fail: 'bad',
  error: 'bad',
  skip: 'skip',
}

export interface DataColumn {
  /** Keys the cells. No dot: a cell's id is `<row id>.<column id>`. */
  id: string
  title: string
  /** Default text. */
  kind?: Kind
  /** A number's unit; for duration and bytes the unit the values are in. */
  unit?: string
  /** For a delta: which way is better. Default none. */
  better?: (typeof BETTER)[number]
}

export type CellValue = string | number
export interface DataCell {
  value: CellValue
  href?: string
  note?: string
}

export interface DataRow extends Node {
  title?: string
  cells: Record<string, CellValue | DataCell>
  detail?: string
  href?: string
}

export interface DataSort {
  column: string
  order?: (typeof ORDERS)[number]
}

/** The data fields a block carries. */
export interface DataSet {
  columns: DataColumn[]
  rows: DataRow[]
  /** Tones for the words in state columns, beside `STATE_WORDS`. */
  states?: Record<string, Tone>
  sort?: DataSort
}

export const CELL = {
  value: 'scalar',
  'href?': 'string',
  'note?': 'string',
} satisfies ShapeOf<DataCell>
const COLUMNS_SHAPE = {
  list: {
    shape: {
      id: 'string',
      title: 'string',
      'kind?': 'string',
      'unit?': 'string',
      'better?': 'string',
    } satisfies ShapeOf<DataColumn>,
  },
} as const
const ROWS_SHAPE = {
  list: {
    shape: {
      ...NODE,
      'title?': 'string',
      cells: { record: { either: ['scalar', { shape: CELL }] } },
      'detail?': 'string',
      'href?': 'string',
    } satisfies ShapeOf<DataRow>,
  },
} as const
const DATA_REST = {
  'states?': { record: 'string' },
  'sort?': { shape: { column: 'string', 'order?': 'string' } satisfies ShapeOf<DataSort> },
} as const
/** The data fields a block must carry. */
export const DATA_SHAPE = {
  columns: COLUMNS_SHAPE,
  rows: ROWS_SHAPE,
  ...DATA_REST,
} satisfies Shape
/** The same fields for a block that may take its data from another block (a chart's `data`). */
export const DATA_SHAPE_OPTIONAL = {
  'columns?': COLUMNS_SHAPE,
  'rows?': ROWS_SHAPE,
  ...DATA_REST,
} satisfies Shape

export const kindOf = (c: DataColumn): Kind =>
  (KINDS as readonly string[]).includes(c.kind as string) ? c.kind! : 'text'
/** Kinds whose values are numbers, shown right-aligned. */
export const numeric = (k: Kind) => ['number', 'percent', 'duration', 'bytes', 'delta'].includes(k)

/** The cell of `row` in column `col` as an object, or undefined when it is empty. */
export function cellOf(row: Pick<Partial<DataRow>, 'cells'>, col: string): DataCell | undefined {
  const v = isObject(row.cells) && Object.hasOwn(row.cells, col) ? row.cells[col] : undefined
  if (typeof v === 'string' || typeof v === 'number') return { value: v }
  return isObject(v) ? v : undefined
}

export const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)

/** The finite number a row holds in column `col`, or undefined. */
export function numberAt(row: Pick<Partial<DataRow>, 'cells'>, col: string): number | undefined {
  const v = cellOf(row, col)?.value
  return finite(v) ? v : undefined
}

/** The tone of a state word: the block's `states` first, then `STATE_WORDS`. */
export function toneOf(word: unknown, states?: Record<string, Tone>): Tone | undefined {
  const w = String(word)
  if (states && Object.hasOwn(states, w) && (TONES as readonly string[]).includes(states[w]!))
    return states[w]
  return Object.hasOwn(STATE_WORDS, w) ? STATE_WORDS[w] : undefined
}

/** The most decimal places `toFixed` and `toLocaleString` take. */
export const MAX_PLACES = 100

/** Decimal places that keep every significant digit as written: 1e-7 has 7, 1.25 has 2. */
export function decimals(n: number): number {
  if (n === 0 || !Number.isFinite(n)) return 0
  const [mantissa, exp] = n.toExponential().split('e')
  const digits = mantissa!.split('.')[1]?.length ?? 0
  return Math.max(digits - Number(exp), 0)
}

/**
 * A number as written, with thousands separators and a true minus sign. One below 1e-6 or at or
 * above 1e21 in size shows in exponent form (`2e-25`, `1.2e21`), as `String(n)` switches there, so
 * a cell never holds a long run of zeros.
 */
export function numberShown(n: number, places?: number): string {
  const size = Math.abs(n)
  // A caller that passes `places` wants the number rounded, so exponent form drops float noise too.
  const mantissa = places === undefined ? n : Number(n.toPrecision(15))
  const text =
    size !== 0 && (size < 1e-6 || size >= 1e21)
      ? mantissa.toExponential().replace('e+', 'e')
      : n.toLocaleString('en-US', {
          maximumFractionDigits: Math.min(places ?? decimals(n), MAX_PLACES),
        })
  return text.replace(/^-/, '−')
}

export const withUnit = (text: string, unit: string | undefined) =>
  !unit ? text : unit === '%' ? `${text}%` : `${text} ${unit}`

const SECONDS: Record<string, number> = { ms: 0.001, s: 1, min: 60, h: 3600 }
const BYTES: Record<string, number> = { B: 1, kB: 1e3, MB: 1e6, GB: 1e9 }

/** `850 ms`, `12.4 s`, `1m 21s`, `2h 05m`. The unit is picked after rounding: 59.96 s is `1m 0s`. */
function duration(n: number, unit = 's'): string {
  const s = Math.abs(n * (SECONDS[unit] ?? 1))
  const sign = n < 0 ? '−' : ''
  const ms = s * 1000
  if (s && Math.round(ms) < 1000) return `${sign}${numberShown(ms, ms < 1 ? 2 : 0)} ms`
  if (Number(s.toFixed(1)) < 60) return `${sign}${numberShown(s, 1)} s`
  const m = Math.round(s)
  if (m < 3600) return `${sign}${Math.floor(m / 60)}m ${m % 60}s`
  return `${sign}${Math.floor(m / 3600)}h ${String(Math.floor((m % 3600) / 60)).padStart(2, '0')}m`
}

/** `512 B`, `1.2 kB`, `3.4 MB`: decimal steps of 1000, picked after rounding (999999 B is `1 MB`). */
function bytes(n: number, unit = 'B'): string {
  const b = n * (BYTES[unit] ?? 1)
  const steps = ['B', 'kB', 'MB', 'GB']
  let i = steps.filter((u) => Math.abs(b) >= BYTES[u]!).length - 1
  const places = (at: number) => (at ? 1 : 0)
  const rounded = (at: number) => Number((b / BYTES[steps[at]!]!).toFixed(places(at)))
  if (i < 0) i = 0
  if (Math.abs(rounded(i)) >= 1000 && i < steps.length - 1) i += 1
  return `${numberShown(b / BYTES[steps[i]!]!, places(i))} ${steps[i]}`
}

/** A signed number: `+1.2`, `−3`, `0`. */
export const signed = (n: number, places?: number) =>
  `${n > 0 ? '+' : ''}${numberShown(n, places)}`.replace(/^\+?−?0$/, '0')

/** A difference in a `%` quantity is in percentage points, so it is not read as the relative change. */
export const diffUnit = (unit: string | undefined) => (unit === '%' ? 'pp' : unit)

export interface Delta {
  /** `+1.2 s`, `−3 pp`, `no change`. */
  text: string
  way: 'better' | 'worse' | 'none'
  tone: Tone
}

/** A change: its signed text and whether it went the better way. The wrong way warns. */
export function delta(col: DataColumn, n: number): Delta {
  const better = col.better ?? 'none'
  const way =
    !n || better === 'none' ? 'none' : (better === 'higher') === n > 0 ? 'better' : 'worse'
  const text = n ? withUnit(signed(n), diffUnit(col.unit)) : 'no change'
  return { text, way, tone: way === 'better' ? 'ok' : way === 'worse' ? 'warn' : 'skip' }
}

/** A cell's value as text for its column's kind: no markup, no link. Empty is ''. */
export function format(col: DataColumn, cell: DataCell | undefined): string {
  if (!cell) return ''
  const v = cell.value
  if (!finite(v)) return String(v)
  const k = kindOf(col)
  if (k === 'percent') return `${numberShown(v, 1)}%`
  if (k === 'duration') return duration(v, col.unit)
  if (k === 'bytes') return bytes(v, col.unit)
  if (k === 'delta') return delta(col, v).text
  return withUnit(numberShown(v), k === 'number' ? col.unit : undefined)
}

const RANK: Record<Tone, number> = { bad: 0, warn: 1, ok: 2, skip: 3 }

/**
 * `rows` in `sort` order, else as written. Numbers compare as numbers, state words by tone (bad
 * first), the rest as text; empty cells go last either way, and ties keep the written order.
 */
export function sortRows(d: DataSet): DataRow[] {
  const col = d.sort && d.columns.find((c) => c.id === d.sort!.column)
  if (!col) return d.rows
  const dir = d.sort!.order === 'desc' ? -1 : 1
  const key = (r: DataRow) => {
    const v = cellOf(r, col.id)?.value
    if (v === undefined) return undefined
    return kindOf(col) === 'state' ? RANK[toneOf(v, d.states) ?? 'skip'] : v
  }
  return d.rows
    .map((r, i) => ({ r, i, k: key(r) }))
    .sort((a, b) => {
      if (a.k === undefined || b.k === undefined)
        return a.k === b.k ? a.i - b.i : a.k === undefined ? 1 : -1
      const c =
        typeof a.k === 'number' && typeof b.k === 'number'
          ? a.k - b.k
          : String(a.k).localeCompare(String(b.k), 'en', { numeric: true })
      return c * dir || a.i - b.i
    })
    .map((x) => x.r)
}

/** The words in a state column with their counts and tones, in the order they first appear. */
export function tally(d: DataSet, col: string): { word: string; n: number; tone: Tone }[] {
  const out = new Map<string, { word: string; n: number; tone: Tone }>()
  for (const r of d.rows) {
    const v = cellOf(r, col)?.value
    if (v === undefined) continue
    const word = String(v)
    const t = out.get(word) ?? { word, n: 0, tone: toneOf(word, d.states) ?? 'skip' }
    t.n += 1
    out.set(word, t)
  }
  return [...out.values()]
}

/** Every cell id, row by row: `<row id>.<column id>`. */
export const cellIds = (d: DataSet) =>
  d.rows.flatMap((r) => d.columns.map((c) => `${r.id}.${c.id}`))

/** The row's name: its `title`, else its first column's text, else its id. */
export const rowTitle = (d: DataSet, r: DataRow) =>
  r.title ?? ((d.columns[0] && format(d.columns[0], cellOf(r, d.columns[0].id))) || r.id)

/** A date as YYYY-MM-DD or YYYY-MM-DDTHH:MM[:SS][Z|±HH:MM] that is a real day and time. */
function validDate(text: string): boolean {
  const m =
    /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?(?:Z|[+-]\d{2}:\d{2})?)?$/.exec(text)
  if (!m) return false
  const [y, mo, d, h = 0, mi = 0, sec = 0] = m
    .slice(1)
    .map((x) => (x === undefined ? 0 : Number(x)))
  const day = new Date(Date.UTC(y!, mo! - 1, d))
  return (
    day.getUTCFullYear() === y &&
    day.getUTCMonth() === mo! - 1 &&
    day.getUTCDate() === d &&
    h < 24 &&
    mi < 60 &&
    sec < 60
  )
}

const LINK_MSG =
  'must be an http or https link, mailto:, a #anchor or a repo path; other schemes cannot be opened'
const list = (xs: readonly string[]) => xs.join(', ')

/** What the shape cannot say about a data set: column kinds and units, cell values, states, sort. */
export function checkData(d: DataSet, at: string, nodes = false): string[] {
  const errors: string[] = []
  const field = nodes ? 'nodes' : 'rows'
  if (!d.columns.length && !nodes) errors.push(`${at}: needs at least one column`)
  if (!d.rows.length) errors.push(`${at}: needs at least one ${nodes ? 'node' : 'row'}`)
  const cols = new Map<string, DataColumn>()
  d.columns.forEach((c, i) => {
    const where = itemAt(at, 'columns', i, c)
    if (cols.has(c.id)) errors.push(`${where}: column id "${c.id}" is used twice`)
    if (c.id.includes('.'))
      errors.push(`${where}: a column id holds no dot; a cell's id is <row id>.<column id>`)
    cols.set(c.id, c)
    if (c.kind !== undefined && !(KINDS as readonly string[]).includes(c.kind))
      errors.push(`${where}: \`kind\` must be one of: ${list(KINDS)}`)
    const units = UNITS[kindOf(c)]
    if (units && c.unit !== undefined && !units.includes(c.unit))
      errors.push(`${where}: a ${kindOf(c)} \`unit\` must be one of: ${list(units)}`)
    if (c.better !== undefined && kindOf(c) !== 'delta')
      errors.push(`${where}: \`better\` is only for a delta column`)
    else if (c.better !== undefined && !(BETTER as readonly string[]).includes(c.better))
      errors.push(`${where}: \`better\` must be one of: ${list(BETTER)}`)
  })
  for (const [w, t] of Object.entries(d.states ?? {}))
    if (!(TONES as readonly string[]).includes(t))
      errors.push(`${at}: \`states.${w}\` must be one of: ${list(TONES)}`)
  const words = list([...new Set([...Object.keys(d.states ?? {}), ...Object.keys(STATE_WORDS)])])
  d.rows.forEach((r, i) => {
    const where = itemAt(at, field, i, r)
    if (r.href !== undefined && !linkTarget(r.href)) errors.push(`${where}: \`href\` ${LINK_MSG}`)
    for (const key of Object.keys(r.cells)) {
      const c = cols.get(key)
      const cell = `${where}: \`cells.${key}\``
      if (!c) {
        errors.push(`${cell} names no column; use one of: ${list([...cols.keys()])}`)
        continue
      }
      const raw = r.cells[key]
      const { value, href } = isObject(raw)
        ? (raw as unknown as DataCell)
        : { value: raw, href: undefined }
      const k = kindOf(c)
      if (typeof value === 'boolean') errors.push(`${cell} must be a string or a number`)
      else if (numeric(k) && !finite(value)) errors.push(`${cell} must be a number (${k} column)`)
      else if (k === 'state' && !toneOf(value, d.states))
        errors.push(
          `${cell}: "${value}" has no tone; use one of: ${words}, or map it in \`states\``,
        )
      else if (k === 'date' && !validDate(String(value)))
        errors.push(`${cell} must be a date written YYYY-MM-DD, or YYYY-MM-DDTHH:MM`)
      const target = href ?? (k === 'link' ? String(value) : undefined)
      if (target !== undefined && !linkTarget(target)) errors.push(`${cell}: the link ${LINK_MSG}`)
    }
  })
  if (d.sort) {
    if (!cols.has(d.sort.column))
      errors.push(
        `${at}: \`sort.column\` "${d.sort.column}" is not a column; use one of: ${list([...cols.keys()])}`,
      )
    if (d.sort.order !== undefined && !(ORDERS as readonly string[]).includes(d.sort.order))
      errors.push(`${at}: \`sort.order\` must be asc or desc`)
  }
  return errors
}
