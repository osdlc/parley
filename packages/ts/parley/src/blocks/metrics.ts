/** Named measures as tiles or a table on the left, each with its change; one section per measure. */
import type { BlockOut } from '../lib/doc.ts'
import { escapeHtml, oneOf, prose } from '../lib/doc.ts'
import type { ShapeOf } from '../lib/guard.ts'
import { isObject, itemAt, listOf, NODE } from '../lib/guard.ts'
import type { Tone } from '../lib/data.ts'
import {
  decimals,
  diffUnit,
  finite,
  MAX_PLACES,
  numberShown,
  signed,
  withUnit,
} from '../lib/data.ts'
import { idMark, mdLine, mdText, parts, table } from '../lib/md-kit.ts'
import type { BlockBase, Better, Measure, MetricColumn, MetricsBlock } from './types.ts'
import { defineBlock } from './define.ts'

export const shape = {
  columns: listOf({ id: 'string', title: 'string' } satisfies ShapeOf<MetricColumn>),
  'compare?': { list: 'string' },
  measures: listOf({
    ...NODE,
    title: 'string',
    'unit?': 'string',
    'better?': 'string',
    values: { record: 'number' },
    'threshold?': {
      shape: { 'warn?': 'number', 'bad?': 'number' } satisfies ShapeOf<
        NonNullable<Measure['threshold']>
      >,
    },
    'trend?': { list: 'number' },
    'detail?': 'string',
  } satisfies ShapeOf<Measure>),
  'layout?': 'string',
} satisfies ShapeOf<Omit<MetricsBlock, keyof BlockBase>>

export const BETTER: Better[] = ['lower', 'higher', 'none']
export const LAYOUTS = ['auto', 'tiles', 'table'] as const
/** `auto` draws tiles up to this many measures. */
const MAX_TILES = 6

export { numberShown }

/** One decimal, or enough for two significant digits when the percent is below 1. */
const pctPlaces = (p: number) =>
  Math.abs(p) >= 1 || p === 0 ? 1 : Math.min(1 - Math.floor(Math.log10(Math.abs(p))), MAX_PLACES)

/** The value a measure has in a column, if it is a finite number. */
function valueIn(m: Measure, col: string | undefined): number | undefined {
  if (col === undefined || !isObject(m.values) || !Object.hasOwn(m.values, col)) return undefined
  const v = m.values[col]
  return finite(v) ? v : undefined
}

/** The two column ids the change runs between: `compare`, or the first and last column. */
function compared(b: MetricsBlock): [string, string] | undefined {
  if (Array.isArray(b.compare) && b.compare.length === 2) return [b.compare[0]!, b.compare[1]!]
  const cols = Array.isArray(b.columns) ? b.columns : []
  return cols.length >= 2 ? [cols[0]!.id, cols.at(-1)!.id] : undefined
}

export interface Change {
  diff: number
  /** Percent of the first value's size; undefined when it is 0. */
  pct: number | undefined
  /** `worse` is the wrong way for `better`; `none` when no way is better or nothing changed. */
  way: 'better' | 'worse' | 'none'
  tone: Tone
}

/**
 * The change in a measure between the two compared columns, when both have a value and the change
 * and its percent are finite numbers. `check` reports one that overflows.
 */
export function change(m: Measure, pair: [string, string] | undefined): Change | undefined {
  const from = valueIn(m, pair?.[0])
  const to = valueIn(m, pair?.[1])
  if (from === undefined || to === undefined) return undefined
  const places = Math.max(decimals(from), decimals(to))
  // Rounding to the places written drops float noise (0.3 − 0.1). Past 100 places `toFixed` cannot
  // be used, so round to 15 significant digits instead (3e-300 − 1e-300 is 2e-300).
  const raw = to - from
  const diff = places > MAX_PLACES ? Number(raw.toPrecision(15)) : Number(raw.toFixed(places))
  const pct = from === 0 ? undefined : (diff / Math.abs(from)) * 100
  if (!Number.isFinite(diff) || (pct !== undefined && !Number.isFinite(pct))) return undefined
  const better = oneOf(m.better, BETTER, 'none')
  const up = diff > 0
  const way =
    diff === 0 || better === 'none' ? 'none' : (better === 'higher') === up ? 'better' : 'worse'
  return { diff, pct, way, tone: tone(m, way, pct) }
}

function tone(m: Measure, way: Change['way'], pct: number | undefined): Tone {
  if (way === 'better') return 'ok'
  if (way === 'none') return 'skip'
  const t = isObject(m.threshold) ? m.threshold : undefined
  // With no threshold there is no measure of how far is too far, so the wrong way only warns.
  if (!t || (!finite(t.warn) && !finite(t.bad))) return 'warn'
  const amount = pct === undefined ? Infinity : Math.abs(pct)
  if (finite(t.bad) && amount > t.bad) return 'bad'
  if (finite(t.warn) && amount > t.warn) return 'warn'
  return 'skip'
}

const arrow = (c: Change) => (c.diff > 0 ? '▲' : c.diff < 0 ? '▼' : '')

/** `−64 ms (−30.2%)`, `+5 pp (+50%)` for a `%` measure, or `no change`; no arrow. */
function changeValue(c: Change, unit: string | undefined): string {
  if (c.diff === 0) return 'no change'
  const pct = c.pct === undefined ? '' : ` (${signed(c.pct, pctPlaces(c.pct))}%)`
  return `${withUnit(signed(c.diff), diffUnit(unit))}${pct}`
}

/** The change as a screen reader should say it: `pp` is read as `points`, or `point` for exactly 1. */
const spokenChange = (c: Change, unit: string | undefined) =>
  unit === '%' ? changeValue(c, Math.abs(c.diff) === 1 ? 'point' : 'points') : changeValue(c, unit)

/** `▼ −64 ms (−30.2%)`, or `no change`. */
function changeText(c: Change, unit: string | undefined): string {
  return c.diff === 0 ? 'no change' : `${arrow(c)} ${changeValue(c, unit)}`
}

/** The change as a chip. The arrow is hidden from screen readers; the sign and the word carry it. */
function chip(c: Change | undefined, unit: string | undefined): string {
  if (!c) return '<span class="chip tone-skip">–</span>'
  const word = c.way === 'none' ? '' : ` <span class="sr-only">${c.way}</span>`
  if (c.diff === 0) return `<span class="chip mt-delta tone-${c.tone}">no change</span>`
  // The difference and the percent each stay whole; a narrow tile wraps between them.
  const pct =
    c.pct === undefined
      ? ''
      : ` <span class="mt-p">(${escapeHtml(signed(c.pct, pctPlaces(c.pct)))}%)</span>`
  return `<span class="chip mt-delta tone-${c.tone}"><span aria-hidden="true">${arrow(c)}</span> <span class="mt-d">${escapeHtml(withUnit(signed(c.diff), diffUnit(unit)))}</span>${pct}${word}</span>`
}

function trendOf(m: Measure): number[] {
  return Array.isArray(m.trend) ? m.trend.filter(finite) : []
}

/** A sparkline of the trend, with the numbers as its text alternative unless `hidden`. */
function spark(m: Measure, hidden = false): string {
  const v = trendOf(m)
  if (v.length < 2) return ''
  const w = 96
  const h = 24
  const pad = 3
  const min = Math.min(...v)
  const span = Math.max(...v) - min || 1
  const pts = v.map(
    (y, i) =>
      [
        pad + (i * (w - 2 * pad)) / (v.length - 1),
        h - pad - ((y - min) / span) * (h - 2 * pad),
      ] as const,
  )
  const [lx, ly] = pts.at(-1)!
  const text = `Trend of ${m.title}: ${v.map((n) => withUnit(numberShown(n), m.unit)).join(', ')}`
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" ${hidden ? 'aria-hidden="true"' : `role="img" aria-label="${escapeHtml(text)}"`}><title>${escapeHtml(text)}</title><polyline points="${pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')}"/><circle cx="${lx.toFixed(1)}" cy="${ly.toFixed(1)}" r="2.2"/></svg>`
}

const shown = (m: Measure, col: string | undefined) => {
  const v = valueIn(m, col)
  return v === undefined ? '–' : withUnit(numberShown(v), m.unit)
}

function layoutOf(b: MetricsBlock, columns: MetricColumn[]): 'tiles' | 'table' {
  const l = oneOf(b.layout, LAYOUTS, 'auto')
  if (l !== 'auto') return l
  return b.measures.length <= MAX_TILES && columns.length === 2 ? 'tiles' : 'table'
}

export function render(b: MetricsBlock): BlockOut {
  const columns = Array.isArray(b.columns) ? b.columns : []
  const label = new Map(columns.map((c) => [c.id, c.title]))
  const pair = compared(b)
  const name = (id: string) => escapeHtml(label.get(id) ?? id)
  const head = pair
    ? `<p class="mt-cmp">Change from <b>${name(pair[0])}</b> to <b>${name(pair[1])}</b></p>`
    : ''
  let left: string
  if (layoutOf(b, columns) === 'tiles') {
    const tiles = b.measures.map((m) => {
      const c = change(m, pair)
      const at = pair?.[1] ?? columns[0]?.id
      const from = pair
        ? `<span class="mt-from">from ${escapeHtml(shown(m, pair[0]))} on ${name(pair[0])}</span>`
        : ''
      // A short spoken name: the measure, its value and its change. The trend is in the section.
      const spoken = [
        `${m.title}: ${shown(m, at)}`,
        c ? `${spokenChange(c, m.unit)}${c.way === 'none' ? '' : ` ${c.way}`}` : '',
      ].filter(Boolean)
      return `<button type="button" class="mt-tile" data-node="${escapeHtml(m.id)}" aria-label="${escapeHtml(spoken.join(', '))}"><span class="mt-label">${escapeHtml(m.title)}</span><span class="mt-value">${escapeHtml(shown(m, at))}</span>${from}<span class="mt-foot">${pair ? chip(c, m.unit) : ''}${spark(m, true)}</span></button>`
    })
    left = `<div class="metrics">${head}<div class="mt-tiles">${tiles.join('')}</div></div>`
  } else {
    const trend = b.measures.some((m) => trendOf(m).length >= 2)
    const rows = b.measures.map(
      (m) =>
        `<tr data-node="${escapeHtml(m.id)}"><th scope="row"><button type="button" class="node-btn">${escapeHtml(m.title)}</button></th>${columns.map((c) => `<td class="num">${escapeHtml(shown(m, c.id))}</td>`).join('')}${pair ? `<td>${chip(change(m, pair), m.unit)}</td>` : ''}${trend ? `<td>${spark(m)}</td>` : ''}</tr>`,
    )
    left = `<div class="metrics">${head}<div class="mt-wrap"><table class="mt-table"><thead><tr><th scope="col">Measure</th>${columns.map((c) => `<th scope="col" class="num">${escapeHtml(c.title)}</th>`).join('')}${pair ? '<th scope="col">Change</th>' : ''}${trend ? '<th scope="col">Trend</th>' : ''}</tr></thead><tbody>${rows.join('')}</tbody></table></div></div>`
  }
  const sections = b.measures.map((m, i) => {
    const better = oneOf(m.better, BETTER, 'none')
    const t = isObject(m.threshold) ? m.threshold : {}
    const kicker = [
      better === 'none' ? '' : `${better === 'lower' ? 'Lower' : 'Higher'} is better`,
      finite(t.warn) ? `warn past ${numberShown(t.warn)}%` : '',
      finite(t.bad) ? `bad past ${numberShown(t.bad)}%` : '',
    ].filter(Boolean)
    const v = trendOf(m)
    return {
      id: m.id,
      n: i + 1,
      title: m.title,
      source: m.source,
      html: `<h2>${i + 1}. ${escapeHtml(m.title)}</h2>${kicker.length ? `<div class="kicker">${escapeHtml(kicker.join(' · '))}</div>` : ''}${prose(m.detail)}<table><thead><tr><th>Column</th><th>Value</th></tr></thead><tbody>${columns.map((c) => `<tr><td>${escapeHtml(c.title)}</td><td class="mono">${escapeHtml(shown(m, c.id))}</td></tr>`).join('')}</tbody></table>${pair ? `<p>Change: ${chip(change(m, pair), m.unit)}</p>` : ''}${v.length >= 2 ? `<p class="muted">Trend, oldest first: ${escapeHtml(v.map((n) => numberShown(n)).join(', '))}</p>` : ''}`,
    }
  })
  return { left, sections }
}

export function check(b: MetricsBlock, at: string): string[] {
  const errors: string[] = []
  if (!b.columns.length) errors.push(`${at}: needs at least one column`)
  if (!b.measures.length) errors.push(`${at}: needs at least one measure`)
  const cols = new Set<string>()
  b.columns.forEach((c, i) => {
    if (cols.has(c.id))
      errors.push(`${itemAt(at, 'columns', i, c)}: column id "${c.id}" is used twice`)
    cols.add(c.id)
  })
  const known = [...cols].join(', ')
  if (b.compare) {
    if (b.compare.length !== 2 || b.compare[0] === b.compare[1])
      errors.push(`${at}: \`compare\` must name two different columns, from and to`)
    for (const id of b.compare)
      if (!cols.has(id))
        errors.push(`${at}: \`compare\` names "${id}", which is not a column; use one of: ${known}`)
  }
  if (b.layout !== undefined && !oneOf(b.layout, LAYOUTS, undefined))
    errors.push(`${at}: \`layout\` must be auto, tiles or table`)
  const pair = compared(b)
  b.measures.forEach((m, i) => {
    const where = itemAt(at, 'measures', i, m)
    const keys = Object.keys(m.values)
    if (!keys.length) errors.push(`${where}: \`values\` needs at least one column`)
    for (const k of keys)
      if (!cols.has(k))
        errors.push(`${where}: \`values.${k}\` names no column; use one of: ${known}`)
    if (m.better !== undefined && !oneOf(m.better, BETTER, undefined))
      errors.push(`${where}: \`better\` must be lower, higher or none`)
    if (m.trend && m.trend.length < 2) errors.push(`${where}: \`trend\` needs at least 2 numbers`)
    const from = valueIn(m, pair?.[0])
    const to = valueIn(m, pair?.[1])
    if (pair && from !== undefined && to !== undefined && !change(m, pair)) {
      const span = `${where}: the change from \`values.${pair[0]}\` to \`values.${pair[1]}\``
      // A new unit rescales the difference but not the percent, which is a ratio.
      errors.push(
        Number.isFinite(to - from)
          ? `${span}: the percent change is too large to compute`
          : `${span} is too large to compute; scale the values to another unit`,
      )
    }
    const t = m.threshold
    if (!t) return
    if (m.better !== 'lower' && m.better !== 'higher')
      errors.push(`${where}: a \`threshold\` needs \`better\` lower or higher`)
    if (t.warn === undefined && t.bad === undefined)
      errors.push(`${where}: \`threshold\` needs \`warn\`, \`bad\` or both`)
    for (const k of ['warn', 'bad'] as const)
      if (t[k] !== undefined && t[k] < 0)
        errors.push(`${where}: \`threshold.${k}\` must be 0 or more`)
    if (t.warn !== undefined && t.bad !== undefined && t.warn > t.bad)
      errors.push(`${where}: \`threshold.warn\` must not be above \`threshold.bad\``)
    const c = change(m, pair)
    if (c?.tone === 'bad' && t.bad !== undefined && !m.detail?.trim())
      errors.push(
        `${where}: the change ${c.pct === undefined ? 'from 0' : `of ${signed(c.pct, pctPlaces(c.pct))}%`} is past \`threshold.bad\` the wrong way, so say why in \`detail\``,
      )
  })
  return errors
}

/** `▁▃▅▇` for a trend. */
function sparkText(v: number[]): string {
  if (v.length < 2) return ''
  const bars = '▁▂▃▄▅▆▇█'
  const min = Math.min(...v)
  const span = Math.max(...v) - min || 1
  return v.map((n) => bars[Math.round(((n - min) / span) * (bars.length - 1))]).join('')
}

export function markdown(b: MetricsBlock): string {
  const pair = compared(b)
  const trend = b.measures.some((m) => trendOf(m).length >= 2)
  const rows = b.measures.map((m) => {
    const c = change(m, pair)
    const word = c && c.way !== 'none' ? `, ${c.way}` : ''
    return [
      `${mdText(`${m.title}${m.unit ? ` (${m.unit})` : ''}`)} ${idMark(m.id)}`,
      ...b.columns.map((col) => {
        const v = valueIn(m, col.id)
        return v === undefined ? '–' : numberShown(v)
      }),
      ...(pair ? [c ? mdText(`${changeText(c, m.unit)}${word}`) : '–'] : []),
      ...(trend ? [sparkText(trendOf(m))] : []),
    ]
  })
  const notes = b.measures
    .filter((m) => m.detail)
    .map((m) => `- **${mdText(m.title)}**: ${mdLine(m.detail!)}`)
  return parts(
    table(
      [
        'Measure',
        ...b.columns.map((c) => mdText(c.title)),
        ...(pair ? ['Δ'] : []),
        ...(trend ? ['Trend'] : []),
      ],
      rows,
    ),
    notes.join('\n'),
  )
}

export default defineBlock<MetricsBlock>({
  type: 'metrics',
  category: 'data',
  tags: ['numbers', 'comparison', 'perf', 'ci', 'sdlc'],
  summary: 'Named measures across columns, with the change between two.',
  example: {
    id: 'perf',
    type: 'metrics',
    columns: [
      {
        id: 'base',
        title: 'main',
      },
      {
        id: 'head',
        title: 'PR',
      },
    ],
    measures: [
      {
        id: 'p95',
        title: 'p95 latency',
        unit: 'ms',
        better: 'lower',
        values: {
          base: 212,
          head: 148,
        },
        threshold: {
          warn: 5,
          bad: 10,
        },
      },
    ],
  },
  shape,
  render,
  check,
  markdown,
})
