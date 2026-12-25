/** Bar, line, area and point charts as inline SVG from the data model in lib/data.ts; no script. */
import type { BlockOut } from '../lib/doc.ts'
import { escapeHtml } from '../lib/doc.ts'
import {
  cellOf,
  checkData,
  type DataColumn,
  type DataRow,
  type DataSet,
  DATA_SHAPE,
  DATA_SHAPE_OPTIONAL,
  format,
  kindOf,
  numberAt,
  numberShown,
  numeric,
  sortRows,
  withUnit,
} from '../lib/data.ts'
import type { ShapeOf } from '../lib/guard.ts'
import { checkShape, isObject, itemAt, listOf, NODE } from '../lib/guard.ts'
import { codeSpan, idMark, mdText, parts, table as mdTable } from '../lib/md-kit.ts'
import type { RenderContext } from './define.ts'
import type { BlockBase, ChartBand, ChartBlock, ChartLine } from './types.ts'
import { defineBlock } from './define.ts'

export const MARKS = ['bar', 'line', 'area', 'point'] as const
export const MAX_POINTS = 240
/** The series colours `--s1` to `--s6`. */
const MAX_SERIES = 6

export const shape = {
  ...DATA_SHAPE_OPTIONAL,
  mark: 'string',
  x: 'string',
  y: { list: 'string' },
  'data?': 'string',
  'stack?': 'boolean',
  'horizontal?': 'boolean',
  'bands?': listOf({
    ...NODE,
    title: 'string',
    from: 'number',
    to: 'number',
  } satisfies ShapeOf<ChartBand>),
  'lines?': listOf({ ...NODE, title: 'string', at: 'number' } satisfies ShapeOf<ChartLine>),
  'maxPoints?': 'number',
} satisfies ShapeOf<Omit<ChartBlock, keyof BlockBase>>

const empty: DataSet = { columns: [], rows: [] }

/** The columns and rows drawn: the block's own, or those of the table `data` names. */
function dataOf(b: ChartBlock, ctx: RenderContext): DataSet {
  const own = { states: b.states, ...(b.sort ? { sort: b.sort } : {}) }
  if (b.data === undefined)
    return { ...own, columns: b.columns ?? [], rows: b.rows ?? [] } as DataSet
  const t = blocksOf(ctx).find((x) => x.id === b.data && x.type === 'table')
  const pick = ({ columns, rows, states, sort }: Record<string, unknown>) => ({
    columns,
    rows,
    states,
    sort,
  })
  return t && !checkShape(pick(t), DATA_SHAPE, '').errors.length
    ? ({ ...own, columns: t.columns, rows: t.rows } as DataSet)
    : empty
}

const blocksOf = (ctx: RenderContext) => {
  const blocks = (ctx.doc as { blocks?: unknown }).blocks
  return (Array.isArray(blocks) ? blocks : []).filter(isObject) as Record<string, any>[]
}

const markId = (b: ChartBlock, r: DataRow, col: string) => `${b.id}.${r.id}.${col}`

/** The series columns that exist, in `y` order. */
const seriesOf = (b: ChartBlock, d: DataSet) =>
  b.y.flatMap((id) => d.columns.find((c) => c.id === id) ?? [])

/** The plotted values, then the thresholds, bands and (own) rows, each an item. */
export function nodeIds(b: ChartBlock, ctx: RenderContext): string[] {
  const d = dataOf(b, ctx)
  return [
    ...d.rows.flatMap((r) =>
      seriesOf(b, d).flatMap((c) => (numberAt(r, c.id) === undefined ? [] : [markId(b, r, c.id)])),
    ),
    ...(b.lines ?? []).map((l) => l.id),
    ...(b.bands ?? []).map((x) => x.id),
    ...(b.data === undefined ? d.rows.map((r) => r.id) : []),
  ]
}

/** Axis tick values that step by 1, 2 or 5 times a power of ten, covering `lo` to `hi`. */
function ticks(lo: number, hi: number): number[] {
  // One value (or all equal): widen so the axis has a span.
  if (hi === lo) hi = lo + (Math.abs(lo) || 1)
  const raw = (hi - lo || 1) / 4
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw)!
  const out: number[] = []
  for (let v = Math.floor(lo / step) * step; v < hi + step * 0.999; v += step)
    out.push(Number(v.toPrecision(12)))
  return out
}

const n1 = (n: number) => Number(n.toFixed(1))
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

/** A mark's shape per series, so a series is told apart without its colour. */
function glyph(i: number, x: number, y: number, r: number, attrs: string, inner = ''): string {
  const k = i % 4
  const tag = ['circle', 'rect', 'polygon', 'polygon'][k]!
  const end = `>${inner}</${tag}>`
  if (k === 0) return `<circle cx="${n1(x)}" cy="${n1(y)}" r="${r}"${attrs}${end}`
  if (k === 1)
    return `<rect x="${n1(x - r)}" y="${n1(y - r)}" width="${2 * r}" height="${2 * r}"${attrs}${end}`
  const pts =
    k === 2
      ? [
          [x, y - r * 1.3],
          [x + r * 1.3, y],
          [x, y + r * 1.3],
          [x - r * 1.3, y],
        ]
      : [
          [x, y - r * 1.3],
          [x + r * 1.2, y + r],
          [x - r * 1.2, y + r],
        ]
  return `<polygon points="${pts.map(([a, c]) => `${n1(a!)},${n1(c!)}`).join(' ')}"${attrs}${end}`
}

/** A pattern id from the block id, safe in `url(#…)`. */
const patId = (b: ChartBlock, k: number) => `p-${b.id.replace(/[^\w-]/g, '_')}-${k}`
/** Per series past the first, a fill pattern over the series colour: bars and areas differ without colour. */
const PATTERNS = [
  '',
  [45, '<path class="pl" d="M0 0V6"/>'],
  [-45, '<path class="pl" d="M0 0V6"/>'],
  [0, '<circle class="pl" cx="3" cy="3" r="1.4"/>'],
  [0, '<path class="pl" d="M0 0V6"/>'],
  [90, '<path class="pl" d="M0 0V6"/>'],
] as const
const pattern = (b: ChartBlock, k: number) => {
  const p = PATTERNS[k % 6]!
  return p === ''
    ? ''
    : `<pattern id="${patId(b, k)}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(${p[0]})"><rect width="6" height="6" class="c${k + 1}" style="fill:var(--c)"/>${p[1]}</pattern>`
}
/** The fill that tells series `k` of a bar or area chart apart; solid for the first. */
const fillOf = (b: ChartBlock, k: number) => (k % 6 ? ` style="fill:url(#${patId(b, k)})"` : '')

const NAMES = { bar: 'Bar', line: 'Line', area: 'Area', point: 'Point' }

export function render(b: ChartBlock, ctx: RenderContext): BlockOut {
  const d = dataOf(b, ctx)
  const rows = sortRows(d)
  const xc = d.columns.find((c) => c.id === b.x)
  const ys = seriesOf(b, d)
  const yc = ys[0]
  const hor = !!b.horizontal && b.mark === 'bar'
  const stack = !!b.stack && (b.mark === 'bar' || b.mark === 'area')
  const label = (r: DataRow) => (xc && format(xc, cellOf(r, xc.id))) || r.id
  // Axis labels keep one unit: a duration column's `0` would read `0 s` beside `100 ms`.
  const show = (v: number) =>
    !yc
      ? String(v)
      : kindOf(yc) === 'number' || kindOf(yc) === 'percent' || kindOf(yc) === 'delta'
        ? format(yc, { value: v })
        : withUnit(numberShown(v), yc.unit)
  const val = (r: DataRow, c: DataColumn) => numberAt(r, c.id)

  // Value domain: stacked sums, thresholds and bands included, zero included for bars and areas.
  const all: number[] = []
  for (const r of rows) {
    let up = 0
    for (const c of ys) {
      const v = val(r, c)
      if (v === undefined) continue
      all.push(stack ? (up += v) : v)
    }
  }
  for (const l of b.lines ?? []) all.push(l.at)
  for (const x of b.bands ?? []) all.push(x.from, x.to)
  if (b.mark === 'bar' || b.mark === 'area') all.push(0)
  const tk = all.length ? ticks(Math.min(...all), Math.max(...all)) : [0, 1]
  const lo = tk[0]!
  const hi = tk.at(-1)!

  const W = 640
  const L = hor ? 120 : 64
  const R = hor ? 36 : 16
  const T = 12
  const B = hor ? 30 : 46
  const H = hor ? Math.max(140, T + B + rows.length * (ys.length * 14 + 14)) : 300
  const [x0, x1, y0, y1] = [L, W - R, T, H - B]
  const cat = (i: number) =>
    hor ? y0 + ((i + 0.5) * (y1 - y0)) / rows.length : x0 + ((i + 0.5) * (x1 - x0)) / rows.length
  const pos = (v: number) =>
    hor ? x0 + ((v - lo) / (hi - lo)) * (x1 - x0) : y1 - ((v - lo) / (hi - lo)) * (y1 - y0)
  const at = (i: number, v: number): [number, number] => (hor ? [pos(v), cat(i)] : [cat(i), pos(v)])

  // The zero line, kept inside the plot when every value is on one side of it.
  const zero = n1(pos(Math.min(Math.max(0, lo), hi)))
  const g: string[] = []
  // Gridlines and value-axis labels.
  for (const t of tk) {
    const p = n1(pos(t))
    g.push(
      hor
        ? `<line class="grid" x1="${p}" x2="${p}" y1="${y0}" y2="${y1}"/><text x="${p}" y="${y1 + 14}" text-anchor="middle">${escapeHtml(show(t))}</text>`
        : `<line class="grid" x1="${x0}" x2="${x1}" y1="${p}" y2="${p}"/><text x="${x0 - 6}" y="${p + 4}" text-anchor="end">${escapeHtml(show(t))}</text>`,
    )
  }
  // Category labels, thinned to fit.
  const skip = Math.ceil(
    rows.length / Math.max(1, Math.floor((hor ? y1 - y0 : x1 - x0) / (hor ? 16 : 70))),
  )
  rows.forEach((r, i) => {
    if (i % skip) return
    const [px, py] = at(i, lo)
    g.push(
      hor
        ? `<text x="${x0 - 6}" y="${n1(py + 4)}" text-anchor="end">${escapeHtml(clip(label(r), 18))}</text>`
        : `<text x="${n1(px)}" y="${y1 + 16}" text-anchor="middle">${escapeHtml(clip(label(r), 16))}</text>`,
    )
  })
  g.push(
    hor
      ? `<line class="ax" x1="${zero}" x2="${zero}" y1="${y0}" y2="${y1}"/>`
      : `<line class="ax" x1="${x0}" x2="${x1}" y1="${zero}" y2="${zero}"/>`,
  )
  if (xc && !hor)
    g.push(
      `<text x="${(x0 + x1) / 2}" y="${H - 6}" text-anchor="middle">${escapeHtml(xc.title)}</text>`,
    )

  // Bands under the marks, thresholds over them.
  for (const x of b.bands ?? []) {
    const [a, c] = [pos(Math.min(x.from, x.to)), pos(Math.max(x.from, x.to))]
    g.push(
      `<g data-node="${escapeHtml(x.id)}"><title>${escapeHtml(x.title)}</title>${
        hor
          ? `<rect class="bd" x="${n1(a)}" y="${y0}" width="${n1(c - a)}" height="${y1 - y0}"/><text x="${n1(a + 4)}" y="${y0 + 11}">${escapeHtml(x.title)}</text>`
          : `<rect class="bd" x="${x0}" y="${n1(c)}" width="${x1 - x0}" height="${n1(a - c)}"/><text x="${x0 + 4}" y="${n1(c + 11)}">${escapeHtml(x.title)}</text>`
      }</g>`,
    )
  }

  const marks: string[] = []
  const gw = ((hor ? y1 - y0 : x1 - x0) / Math.max(rows.length, 1)) * 0.8
  const labels = !stack && (hor ? rows.length * ys.length <= 24 : gw / ys.length >= 38)
  const top = new Map<number, number>()
  ys.forEach((c, k) => {
    const cls = `c${k + 1}`
    const run: [number, number, number][][] = [[]]
    rows.forEach((r, i) => {
      const v = val(r, c)
      if (v === undefined) {
        run.push([])
        return
      }
      const base = stack ? (top.get(i) ?? 0) : 0
      top.set(i, base + (stack ? v : 0))
      const id = markId(b, r, c.id)
      const tip = `<title>${escapeHtml(`${label(r)} · ${c.title}: ${format(c, { value: v })}`)}</title>`
      const attr = ` class="m ${cls}" data-node="${escapeHtml(id)}"${b.mark === 'bar' ? fillOf(b, k) : ''}`
      const [px, py] = at(i, base + v)
      if (b.mark === 'bar') {
        const bw = stack ? gw : gw / ys.length
        // A 2 px gap between bars, none when they are narrow; never below 1 px.
        const w = Math.max(bw - (bw > 6 ? 2 : 0), 1)
        const c0 = cat(i) - gw / 2 + (stack ? 0 : k * bw)
        const [from, to] = [pos(base), pos(base + v)]
        const [a, len] = [Math.min(from, to), Math.abs(to - from)]
        marks.push(
          hor
            ? `<rect${attr} x="${n1(a)}" y="${n1(c0)}" width="${n1(len)}" height="${n1(w)}">${tip}</rect>`
            : `<rect${attr} x="${n1(c0)}" y="${n1(a)}" width="${n1(w)}" height="${n1(len)}">${tip}</rect>`,
        )
        if (labels) {
          const lx = hor ? a + len + 4 : c0 + w / 2
          const ly = hor ? c0 + bw / 2 + 2 : v < 0 ? a + len + 12 : a - 4
          marks.push(
            `<text class="v" x="${n1(lx)}" y="${n1(ly)}" text-anchor="${hor ? 'start' : 'middle'}">${escapeHtml(format(c, { value: v }))}</text>`,
          )
        }
      } else {
        run.at(-1)!.push([px, py, pos(base)])
        marks.push(glyph(k, px, py, 4, attr, tip))
      }
    })
    if (b.mark === 'line' || b.mark === 'area')
      for (const seg of run.filter((s) => s.length)) {
        const line = seg.map(([px, py], j) => `${j ? 'L' : 'M'}${n1(px)} ${n1(py)}`).join('')
        if (b.mark === 'area') {
          const back = seg
            .map(([px, , by]) => `L${n1(px)} ${n1(by)}`)
            .reverse()
            .join('')
          marks.unshift(`<path class="ar ${cls}"${fillOf(b, k)} d="${line}${back}Z"/>`)
        }
        marks.unshift(`<path class="ln ${cls}" d="${line}"/>`)
      }
  })
  // Draw order: areas and lines first, then the marks on them.
  const lines = (b.lines ?? []).map((l) => {
    const p = n1(pos(l.at))
    return `<g data-node="${escapeHtml(l.id)}"><title>${escapeHtml(`${l.title}: ${show(l.at)}`)}</title>${
      hor
        ? `<line class="th" x1="${p}" x2="${p}" y1="${y0}" y2="${y1}"/><text class="v" x="${Number(p) + 4}" y="${y1 - 4}">${escapeHtml(l.title)}</text>`
        : `<line class="th" x1="${x0}" x2="${x1}" y1="${p}" y2="${p}"/><text class="v" x="${x1}" y="${Number(p) - 4}" text-anchor="end">${escapeHtml(l.title)}</text>`
    }</g>`
  })

  // The text alternative: a summary in the SVG and the values as a table under a disclosure.
  const summary = ys.map((c) => {
    const vs = rows.flatMap((r) => val(r, c) ?? [])
    return vs.length
      ? `${c.title}: ${vs.length} values, ${format(c, { value: Math.min(...vs) })} to ${format(c, { value: Math.max(...vs) })}`
      : `${c.title}: no values`
  })
  const name = `${NAMES[b.mark]} chart${b.title ? ` of ${b.title}` : ''}`
  const alt = `${name}. ${summary.join('. ')}. The values are in the data table below.`
  const svg = `<svg viewBox="0 0 ${W} ${H}" role="group" aria-label="${escapeHtml(alt)}"><title>${escapeHtml(name)}</title>${b.mark === 'bar' || b.mark === 'area' ? `<defs>${ys.map((_, k) => pattern(b, k)).join('')}</defs>` : ''}${g.join('')}${marks.join('')}${lines.join('')}</svg>`
  const key =
    ys.length > 1
      ? `<ul class="ch-key">${ys.map((c, k) => `<li><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">${glyph(b.mark === 'line' || b.mark === 'point' ? k : 1, 6, 6, 4.5, ` class="m c${k + 1}"${b.mark === 'bar' || b.mark === 'area' ? fillOf(b, k) : ''}`)}</svg>${escapeHtml(c.title)}</li>`).join('')}</ul>`
      : ''
  const sections = [
    {
      id: b.id,
      title: b.title ?? name,
      html: `<h2>${escapeHtml(b.title ?? name)}</h2><p>${escapeHtml(summary.join('. '))}.</p>`,
    },
  ]
  const titles: Record<string, string> = {}
  const within: Record<string, string> = {}
  const body = rows.map((r) => {
    const cells = ys.map((c) => {
      const v = val(r, c)
      if (v === undefined) return '<td class="num">–</td>'
      const id = markId(b, r, c.id)
      titles[id] = `${label(r)} · ${c.title}`
      within[id] = b.id
      return `<td class="num" tabindex="0" data-node="${escapeHtml(id)}">${escapeHtml(format(c, { value: v }))}</td>`
    })
    return `<tr><th scope="row">${escapeHtml(label(r))}</th>${cells.join('')}</tr>`
  })
  const data = `<details><summary>Data table</summary><div class="tbl"><table class="ch-t"><thead><tr><th scope="col">${escapeHtml(xc?.title ?? '')}</th>${ys.map((c) => `<th scope="col" class="num">${escapeHtml(c.title)}</th>`).join('')}</tr></thead><tbody>${body.join('')}</tbody></table></div></details>`
  return { left: `<div class="ch">${key}${svg}${data}</div>`, sections, titles, within }
}

export function check(b: ChartBlock, at: string, ctx: RenderContext): string[] {
  const errors: string[] = []
  if (!(MARKS as readonly string[]).includes(b.mark))
    errors.push(`${at}: \`mark\` must be one of: ${MARKS.join(', ')}`)
  const own = b.columns !== undefined || b.rows !== undefined
  if (b.data !== undefined) {
    if (own) errors.push(`${at}: use \`data\` or \`columns\` and \`rows\`, not both`)
    const tables = blocksOf(ctx).filter((t) => t.type === 'table')
    // A document that cannot be read (`check` of one block alone) has no tables to name.
    // A table that fails its own shape is reported there; the chart then draws nothing.
    if (
      !tables.some((t) => t.id === b.data) &&
      Array.isArray((ctx.doc as { blocks?: unknown }).blocks)
    )
      errors.push(
        `${at}: \`data\` "${b.data}" is not a table block; tables: ${tables.map((t) => t.id).join(', ') || 'none'}`,
      )
  } else if (b.columns === undefined || b.rows === undefined)
    errors.push(`${at}: needs \`columns\` and \`rows\`, or \`data\` naming a table`)
  else errors.push(...checkData(dataOf(b, ctx), at))
  const d = dataOf(b, ctx)
  if (!d.columns.length) return errors
  const cols = new Map(d.columns.map((c) => [c.id, c]))
  const known = [...cols.keys()].join(', ')
  if (!cols.has(b.x)) errors.push(`${at}: \`x\` "${b.x}" is not a column; use one of: ${known}`)
  if (!b.y.length) errors.push(`${at}: \`y\` needs at least one column`)
  if (b.y.length > MAX_SERIES)
    errors.push(`${at}: \`y\` has ${b.y.length} columns; a chart draws at most ${MAX_SERIES}`)
  if (new Set(b.y).size < b.y.length) errors.push(`${at}: \`y\` names a column twice`)
  for (const id of b.y) {
    const c = cols.get(id)
    if (!c) errors.push(`${at}: \`y\` names "${id}", which is not a column; use one of: ${known}`)
    else if (!numeric(kindOf(c)))
      errors.push(
        `${at}: \`y\` column "${id}" is ${kindOf(c)}; a series needs number, percent, duration, bytes or delta`,
      )
    else if (id === b.x) errors.push(`${at}: \`x\` "${id}" is also in \`y\``)
  }
  const ys = seriesOf(b, d)
  // One scale for every series: they must share a kind and a unit.
  const [first, ...rest] = ys
  for (const c of rest)
    if (kindOf(c) !== kindOf(first!) || c.unit !== first!.unit)
      errors.push(
        `${at}: \`y\` columns share one axis, so "${c.id}" must have the kind and unit of "${first!.id}"; use two charts for different scales`,
      )
  if (b.stack && b.mark !== 'bar' && b.mark !== 'area')
    errors.push(`${at}: \`stack\` is for bar and area charts`)
  if (b.horizontal && b.mark !== 'bar') errors.push(`${at}: \`horizontal\` is for bar charts`)
  if (b.stack && d.rows.some((r) => ys.some((c) => (numberAt(r, c.id) ?? 0) < 0)))
    errors.push(`${at}: a stacked chart needs values of 0 or more`)
  const max = b.maxPoints ?? MAX_POINTS
  if (b.maxPoints !== undefined && (!Number.isInteger(max) || max < 1))
    errors.push(`${at}: \`maxPoints\` must be a whole number, 1 or more`)
  const nums = [
    ...d.rows.flatMap((r) => ys.flatMap((c) => numberAt(r, c.id) ?? [])),
    ...(b.lines ?? []).map((l) => l.at),
    ...(b.bands ?? []).flatMap((x) => [x.from, x.to]),
  ]
  const sums = (b.stack ? d.rows : []).map((r) =>
    ys.reduce((t, c) => t + (numberAt(r, c.id) ?? 0), 0),
  )
  if (nums.length && !Number.isFinite(Math.max(...nums, ...sums) - Math.min(...nums, ...sums, 0)))
    errors.push(`${at}: the values span too large a range to draw; scale them to a smaller unit`)
  const points = d.rows.length * ys.length
  if (points > max)
    errors.push(
      `${at}: ${points} points (${d.rows.length} rows by ${ys.length} series) is over \`maxPoints\` ${max}; draw fewer rows or series, or raise \`maxPoints\``,
    )
  b.bands?.forEach((x, i) => {
    if (x.from >= x.to) errors.push(`${itemAt(at, 'bands', i, x)}: \`from\` must be below \`to\``)
  })
  return errors
}

export function markdown(b: ChartBlock, ctx: RenderContext): string {
  const d = dataOf(b, ctx)
  const rows = sortRows(d)
  const xc = d.columns.find((c) => c.id === b.x)
  const ys = seriesOf(b, d)
  // Rows borrowed from a table (`data`) belong to that table's block, which marks them.
  const own = Array.isArray((b as { rows?: unknown }).rows)
  const notes = [
    ...(b.lines ?? []).map(
      (l) =>
        `- **${mdText(l.title)}**: line at ${mdText(ys[0] ? format(ys[0], { value: l.at }) : String(l.at))} ${idMark(l.id)}`,
    ),
    ...(b.bands ?? []).map(
      (x) => `- **${mdText(x.title)}**: band from ${x.from} to ${x.to} ${idMark(x.id)}`,
    ),
  ]
  return parts(
    `_${NAMES[b.mark]} chart${b.stack ? ', stacked' : ''}${b.horizontal ? ', horizontal' : ''}: ${ys.map((c) => mdText(c.title)).join(', ')} by ${mdText(xc?.title ?? b.x)}._`,
    mdTable(
      [mdText(xc?.title ?? b.x), ...ys.map((c) => mdText(c.title))],
      rows.map((r) => [
        `${(xc && mdText(format(xc, cellOf(r, xc.id)))) || codeSpan(r.id)}${own ? ` ${idMark(r.id)}` : ''}`,
        ...ys.map((c) => {
          const v = numberAt(r, c.id)
          return v === undefined ? '' : mdText(format(c, { value: v }))
        }),
      ]),
      [false, ...ys.map(() => true)],
    ),
    notes.join('\n'),
  )
}

export const css = `.ch{--s1:#2a78d6;--s2:#eb6834;--s3:#1baf7a;--s4:#eda100;--s5:#e87ba4;--s6:#008300}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]) .ch{--s1:#3987e5;--s2:#d95926;--s3:#199e70;--s4:#c98500;--s5:#d55181}}
:root[data-theme=dark] .ch{--s1:#3987e5;--s2:#d95926;--s3:#199e70;--s4:#c98500;--s5:#d55181}
.ch .c1{--c:var(--s1)}.ch .c2{--c:var(--s2)}.ch .c3{--c:var(--s3)}.ch .c4{--c:var(--s4)}.ch .c5{--c:var(--s5)}.ch .c6{--c:var(--s6)}
.ch>svg{display:block;width:100%;height:auto;max-width:720px}
.ch .m{fill:var(--c);stroke:var(--pane);stroke-width:1.5}
.ch .ln{fill:none;stroke:var(--c);stroke-width:2;stroke-linejoin:round}
.ch .ar{fill:var(--c);fill-opacity:.35}
.ch .pl{fill:var(--pane);stroke:var(--pane);stroke-width:2}
.ch .grid{stroke:var(--line)}
.ch .ax{stroke:var(--line-strong)}
.ch .th{stroke:var(--fg);stroke-width:1.5;stroke-dasharray:5 3}
.ch .bd{fill:var(--line)}
.ch text{fill:var(--muted);font:11px var(--sans)}
.ch text.v{fill:var(--fg);stroke:var(--pane);stroke-width:3;paint-order:stroke}
.ch svg [data-node]{cursor:pointer}
.ch .m:hover,.ch .m.on{stroke:var(--fg);stroke-width:2}
.ch g.on .th{stroke-width:3}
.ch-key{display:flex;flex-wrap:wrap;gap:4px 16px;margin:0 0 6px;padding:0;list-style:none}
.ch-key svg{vertical-align:-2px;margin-right:4px}
.ch summary{margin-top:6px;color:var(--muted);cursor:pointer}
.ch-t td[data-node]{cursor:pointer}
.ch-t td.on{box-shadow:inset 0 0 0 1.5px var(--accent)}
.ch-t .num{text-align:right;font-variant-numeric:tabular-nums}
`

export default defineBlock<ChartBlock>({
  type: 'chart',
  category: 'data',
  tags: ['numbers', 'svg', 'perf', 'trend'],
  summary: 'Bar, line, area and point charts over a table or its own rows.',
  example: {
    id: 'bundle-trend',
    type: 'chart',
    title: 'Bundle size by build',
    mark: 'line',
    x: 'build',
    y: ['gzip'],
    columns: [
      {
        id: 'build',
        title: 'Build',
      },
      {
        id: 'gzip',
        title: 'gzip',
        kind: 'number',
        unit: 'KB',
      },
    ],
    rows: [
      {
        id: 'b1',
        cells: {
          build: '3598',
          gzip: 168.1,
        },
      },
      {
        id: 'b2',
        cells: {
          build: '3602',
          gzip: 165.9,
        },
      },
      {
        id: 'b3',
        cells: {
          build: '3611',
          gzip: 171.4,
        },
      },
    ],
    lines: [
      {
        id: 'limit',
        title: 'budget',
        at: 170,
      },
    ],
  },
  shape,
  render,
  check,
  markdown,
  nodeIds,
  css,
})
