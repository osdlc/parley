/** The `chart` block: its data (own or a table's), check rules, SVG, text alternative, items and markdown. */
import { describe, expect, test } from 'vitest'

import type { ChartBlock, TableBlock } from '../src/blocks/types.ts'
import { checkDoc, renderDoc, type ParleyDoc } from '../src/lib/compose.ts'
import { numberAt, signed } from '../src/lib/data.ts'
import { applyOps } from '../src/lib/edit.ts'
import { indexItems } from '../src/lib/items.ts'
import { renderMarkdown } from '../src/lib/markdown.ts'
import { noIds } from './md-ids.ts'

const columns = [
  { id: 'build', title: 'Build' },
  { id: 'gzip', title: 'gzip', kind: 'number' as const, unit: 'KB' },
  { id: 'raw', title: 'raw', kind: 'number' as const, unit: 'KB' },
]
const rows = [
  { id: 'b1', cells: { build: '3598', gzip: 168.1, raw: 510 } },
  { id: 'b2', cells: { build: '3602', gzip: 165.9, raw: 502 } },
  { id: 'b3', cells: { build: '3611', gzip: 171.4 } },
]
const chart = (over: Partial<ChartBlock> = {}): ChartBlock => ({
  id: 'trend',
  type: 'chart',
  title: 'Bundle size',
  mark: 'line',
  x: 'build',
  y: ['gzip'],
  columns,
  rows,
  ...over,
})
const doc = (...blocks: ParleyDoc['blocks']): ParleyDoc => ({
  id: 'd',
  title: 'D',
  created: '2026-10-21',
  blocks,
})
const errors = (b: ChartBlock, ...more: ParleyDoc['blocks']) => checkDoc(doc(b, ...more))
/** The page without its styles and script, so a class name only matches markup. */
const html = (b: ChartBlock, ...more: ParleyDoc['blocks']) =>
  renderDoc(doc(b, ...more)).replace(/<(style|script)[\s\S]*?<\/\1>/g, '')
const table: TableBlock = { id: 'bundles', type: 'table', columns, rows }

describe('data helpers', () => {
  test('numberAt reads a finite number only', () => {
    expect(numberAt(rows[0]!, 'gzip')).toBe(168.1)
    expect(numberAt(rows[2]!, 'raw')).toBeUndefined()
    expect(numberAt(rows[0]!, 'build')).toBeUndefined()
  })
  test('signed', () => {
    expect(signed(3)).toBe('+3')
    expect(signed(-3)).toBe('−3')
    expect(signed(0)).toBe('0')
  })
})

describe('check', () => {
  test('a good chart, own data or a named table', () => {
    expect(errors(chart())).toEqual([])
    const { columns: _c, rows: _r, ...linked } = chart({ data: 'bundles' })
    expect(errors(linked as ChartBlock, table)).toEqual([])
  })
  test('data and own rows are exclusive; data names a table', () => {
    expect(errors(chart({ data: 'bundles' }), table).join('\n')).toContain('not both')
    const { columns: _c, rows: _r, ...linked } = chart({ data: 'nope' })
    expect(errors(linked as ChartBlock, table).join('\n')).toContain(
      '`data` "nope" is not a table block; tables: bundles',
    )
    const { columns: _c2, rows: _r2, ...bare } = chart()
    expect(errors(bare as ChartBlock).join('\n')).toContain('needs `columns` and `rows`')
  })
  test('mark, x and y', () => {
    expect(errors(chart({ mark: 'pie' as 'bar' })).join('\n')).toContain(
      '`mark` must be one of: bar, line, area, point',
    )
    expect(errors(chart({ x: 'zip' })).join('\n')).toContain('`x` "zip" is not a column')
    expect(errors(chart({ y: [] })).join('\n')).toContain('at least one column')
    expect(errors(chart({ y: ['build'] })).join('\n')).toContain('a series needs number')
    expect(errors(chart({ y: ['gzip', 'gzip'] })).join('\n')).toContain('names a column twice')
  })
  test('series share one axis', () => {
    const cs = [...columns, { id: 'ms', title: 'ms', kind: 'duration' as const, unit: 'ms' }]
    const rs = rows.map((r) => ({ ...r, cells: { ...r.cells, ms: 5 } }))
    expect(errors(chart({ columns: cs, rows: rs, y: ['gzip', 'ms'] })).join('\n')).toContain(
      'must have the kind and unit of "gzip"',
    )
  })
  test('stack, horizontal, bands and the point cap', () => {
    expect(errors(chart({ stack: true })).join('\n')).toContain('bar and area')
    expect(errors(chart({ horizontal: true })).join('\n')).toContain('bar charts')
    expect(
      errors(
        chart({ mark: 'bar', stack: true, rows: [{ id: 'n', cells: { build: 'x', gzip: -1 } }] }),
      ).join('\n'),
    ).toContain('0 or more')
    expect(
      errors(chart({ bands: [{ id: 'bd', title: 'b', from: 5, to: 1 }] })).join('\n'),
    ).toContain('`from` must be below `to`')
    expect(errors(chart({ maxPoints: 2 })).join('\n')).toContain(
      '3 points (3 rows by 1 series) is over `maxPoints` 2',
    )
    const big = Array.from({ length: 300 }, (_, i) => ({
      id: `r${i}`,
      cells: { build: String(i), gzip: i },
    }))
    expect(errors(chart({ rows: big })).join('\n')).toContain('over `maxPoints` 240')
  })
  test('more than six series is refused', () => {
    const cs = [
      { id: 'x', title: 'X' },
      ...'abcdefg'.split('').map((id) => ({ id, title: id, kind: 'number' as const })),
    ]
    const cells = Object.fromEntries('abcdefg'.split('').map((id) => [id, 1]))
    expect(
      errors(
        chart({
          columns: cs,
          rows: [{ id: 'r', cells: { x: 'k', ...cells } }],
          x: 'x',
          y: [...'abcdefg'],
        }),
      ).join('\n'),
    ).toContain('at most 6')
  })
})

describe('render', () => {
  test('a line chart has a summary, one mark per value, a gap for an empty cell and a data table', () => {
    const out = html(chart({ y: ['gzip', 'raw'] }))
    expect(out).toContain('role="group"')
    expect(out).toContain('Line chart of Bundle size. gzip: 3 values, 165.9 KB to 171.4 KB')
    for (const id of ['trend.b1.gzip', 'trend.b2.raw', 'trend.b3.gzip'])
      expect(out).toContain(`data-node="${id}"`)
    expect(out).not.toContain('data-node="trend.b3.raw"')
    expect(out).toContain('<summary>Data table</summary>')
    expect(out).toContain('<td class="num">–</td>')
    // Series are told apart by shape and the legend, not colour alone.
    expect(out).toContain('<circle')
    expect(out).toContain('<rect x=')
    expect(out).toContain('class="ch-key"')
  })
  test('a single series has no legend', () => {
    expect(html(chart())).not.toContain('ch-key')
  })
  test('bars: grouped, stacked, horizontal, labelled', () => {
    const grouped = html(chart({ mark: 'bar', y: ['gzip', 'raw'] }))
    expect((grouped.match(/<rect class="m c1"/g) ?? []).length).toBe(3)
    expect(grouped).toContain('class="v"')
    const stacked = html(chart({ mark: 'bar', stack: true, horizontal: true, y: ['gzip', 'raw'] }))
    expect(stacked).toContain('text-anchor="end">3598')
    expect(stacked).not.toContain('class="v"')
  })
  test('area and point', () => {
    expect(html(chart({ mark: 'area', stack: true, y: ['gzip', 'raw'] }))).toContain(
      'class="ar c1"',
    )
    const pts = html(chart({ mark: 'point' }))
    expect(pts).not.toContain('class="ln')
    expect(pts).toContain('<circle')
  })
  test('thresholds and bands are items on the chart', () => {
    const b = chart({
      lines: [{ id: 'limit', title: 'budget', at: 170 }],
      bands: [{ id: 'ok', title: 'target', from: 160, to: 169 }],
    })
    const out = html(b)
    expect(out).toContain('data-node="limit"')
    expect(out).toContain('data-node="ok"')
    const ids = indexItems(doc(b)).items.map((i) => i.id)
    expect(ids).toContain('limit')
    expect(ids).toContain('ok')
  })
  test('a chart drawn from a table follows the table', () => {
    const { columns: _c, rows: _r, ...linked } = chart({ data: 'bundles' })
    const out = html(linked as ChartBlock, table)
    expect(out).toContain('data-node="trend.b1.gzip"')
    const edited = applyOps(doc(table, linked as ChartBlock), [
      { kind: 'doc.set', item: 'b1.gzip', path: 'value', value: 150 },
    ])
    expect(edited, JSON.stringify(edited)).toMatchObject({ ok: true })
  })
  test('text is escaped', () => {
    const out = html(chart({ title: '<img onerror=x>' }))
    expect(out).not.toContain('<img onerror')
  })
  test('rows follow `sort`', () => {
    const out = html(chart({ mark: 'bar', sort: { column: 'gzip', order: 'desc' } }))
    expect(out.indexOf('<th scope="row">3611')).toBeLessThan(out.indexOf('<th scope="row">3602'))
  })
})

describe('edge cases', () => {
  const one = (v: number) => [{ id: 'r', cells: { build: 'a', gzip: v } }]
  const noNaN = (out: string) => {
    expect(out).not.toMatch(/NaN|Infinity/)
  }
  test('one row, all-equal and all-zero values draw real numbers', () => {
    for (const mark of ['bar', 'line', 'area', 'point'] as const)
      for (const v of [0, 5, -3]) noNaN(html(chart({ mark, rows: one(v) })))
    const same = [1, 2, 3].map((i) => ({ id: `s${i}`, cells: { build: `${i}`, gzip: 7 } }))
    noNaN(html(chart({ mark: 'bar', rows: same })))
    noNaN(html(chart({ mark: 'line', rows: same })))
    expect(errors(chart({ rows: one(0) }))).toEqual([])
  })
  test('240 rows at the cap draw bars with a positive width', () => {
    const many = Array.from({ length: 240 }, (_, i) => ({
      id: `r${i}`,
      cells: { build: String(i), gzip: i + 1 },
    }))
    const b = chart({ mark: 'bar', rows: many })
    expect(errors(b)).toEqual([])
    const widths = [...html(b).matchAll(/<rect class="m c1"[^>]* width="([^"]+)"/g)].map((m) =>
      Number(m[1]),
    )
    expect(widths).toHaveLength(240)
    expect(Math.min(...widths)).toBeGreaterThanOrEqual(1)
  })
  test('bars and areas differ by pattern as well as colour, and the legend shows the same cue', () => {
    for (const mark of ['bar', 'area'] as const) {
      const out = html(chart({ mark, y: ['gzip', 'raw'] }))
      expect(out).toContain('<pattern id="p-trend-1"')
      // The second series' marks and its legend swatch use the pattern; the first stays solid.
      expect(out.match(/style="fill:url\(#p-trend-1\)"/g)!.length).toBeGreaterThanOrEqual(
        mark === 'bar' ? 3 : 2,
      )
      expect(out).not.toContain('url(#p-trend-0)')
    }
    expect(html(chart({ mark: 'bar' }))).not.toContain('<pattern')
  })
  test('a value range too large to draw is refused', () => {
    expect(
      errors(
        chart({ rows: [...one(1e308), { id: 'q', cells: { build: 'b', gzip: -1e308 } }] }),
      ).join('\n'),
    ).toContain('too large a range')
  })
  test('the zero line stays inside the plot when all values are negative', () => {
    const out = html(chart({ rows: [one(-5)[0]!, { id: 'q', cells: { build: 'b', gzip: -9 } }] }))
    const y = Number(/class="ax"[^>]* y1="([^"]+)"/.exec(out)![1])
    expect(y).toBeGreaterThanOrEqual(12)
    expect(y).toBeLessThanOrEqual(254)
  })
  test('a linked table with invalid rows is reported by the table; the chart draws nothing', () => {
    const bad = { ...table, rows: [{ id: 'b1', cells: 5 }] } as unknown as TableBlock
    const { columns: _c, rows: _r, ...linked } = chart({ data: 'bundles' })
    const found = errors(linked as ChartBlock, bad)
    expect(found).toHaveLength(1)
    expect(found[0]).toContain('table bundles')
    expect(() => html(linked as ChartBlock, bad)).not.toThrow()
  })
  test('a line with an empty cell breaks, and a lone point keeps its mark', () => {
    const rs = [
      { id: 'a', cells: { build: '1', gzip: 1 } },
      { id: 'b', cells: { build: '2' } },
      { id: 'c', cells: { build: '3', gzip: 3 } },
      { id: 'd', cells: { build: '4', gzip: 4 } },
    ]
    const out = html(chart({ rows: rs }))
    expect((out.match(/<path class="ln c1" d="M[^"]*"/g) ?? []).length).toBe(2)
    expect(out).not.toContain('data-node="trend.b.gzip"')
    expect(out).toContain('data-node="trend.a.gzip"')
    // The first segment is one point: a move and no line, with its glyph drawn.
    expect(out).toMatch(/d="M[\d. ]+"/)
  })
})

describe('items', () => {
  test('each plotted value is an item `<chart id>.<row id>.<column id>`', () => {
    const items = indexItems(doc(chart({ y: ['gzip', 'raw'] }))).items
    const marks = items.filter((i) => i.id.startsWith('trend.'))
    expect(marks.map((m) => m.id).sort()).toEqual([
      'trend.b1.gzip',
      'trend.b1.raw',
      'trend.b2.gzip',
      'trend.b2.raw',
      'trend.b3.gzip',
    ])
    expect(marks.every((m) => m.derived && m.block === 'trend')).toBe(true)
  })
  test('a chart id may not repeat a row id', () => {
    expect(errors(chart({ id: 'b1' })).join('\n')).toContain('"b1" is already used')
  })
})

describe('markdown', () => {
  test('a caption, the values as a table and the thresholds', () => {
    const md = noIds(
      renderMarkdown(doc(chart({ lines: [{ id: 'limit', title: 'budget', at: 170 }] }))),
    )
    expect(md).toContain('_Line chart: gzip by Build._')
    expect(md).toContain('| Build | gzip |')
    expect(md).toContain('| 3598 | 168.1 KB |')
    expect(md).toContain('- **budget**: line at 170 KB')
  })
})
