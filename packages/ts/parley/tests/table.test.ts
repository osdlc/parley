/** The shared data model (lib/data.ts) and the `table` block: format, check, render, markdown and item ids. */
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { CliContext } from '@osdlc/cli-tool'
import { describe, expect, test } from 'vitest'

import * as table from '../src/blocks/table.ts'
import type { TableBlock } from '../src/blocks/types.ts'
import { set } from '../src/commands/edit.ts'
import { main as get } from '../src/commands/get.ts'
import { checkDoc, renderDoc, type ParleyDoc } from '../src/lib/compose.ts'
import * as data from '../src/lib/data.ts'
import { applyOps } from '../src/lib/edit.ts'
import { type DocOp, indexItems, valueAt } from '../src/lib/items.ts'
import { renderMarkdown } from '../src/lib/markdown.ts'
import { noIds } from './md-ids.ts'

const tests = (over: Partial<TableBlock> = {}): TableBlock => ({
  id: 'tests',
  type: 'table',
  columns: [
    { id: 'suite', title: 'Suite' },
    { id: 'result', title: 'Result', kind: 'state' },
    { id: 'time', title: 'Time', kind: 'duration' },
    { id: 'change', title: 'vs main', kind: 'delta', unit: 's', better: 'lower' },
  ],
  rows: [
    { id: 'unit', cells: { suite: 'unit', result: 'pass', time: 12.4, change: -0.8 } },
    {
      id: 'e2e',
      cells: { suite: 'e2e', result: 'fail', time: 81, change: { value: 6, note: 'retries' } },
      detail: 'Times out.',
    },
    { id: 'fuzz', cells: { suite: 'fuzz', result: 'skip' } },
  ],
  tally: 'result',
  ...over,
})
const doc = (b: TableBlock): ParleyDoc => ({
  id: 'd',
  title: 'D',
  created: '2026-10-21',
  blocks: [b],
})
const col = (kind: data.Kind, over: Partial<data.DataColumn> = {}): data.DataColumn => ({
  id: 'c',
  title: 'C',
  kind,
  ...over,
})
const fmt = (c: data.DataColumn, value: data.CellValue) => data.format(c, { value })

describe('data: format', () => {
  test('numbers, units, percent, duration and bytes', () => {
    expect(fmt(col('number', { unit: 'ms' }), 12345.5)).toBe('12,345.5 ms')
    expect(fmt(col('number'), -3)).toBe('−3')
    expect(fmt(col('percent'), 87.46)).toBe('87.5%')
    expect(fmt(col('duration'), 0.85)).toBe('850 ms')
    expect(fmt(col('duration'), 12.4)).toBe('12.4 s')
    expect(fmt(col('duration'), 81)).toBe('1m 21s')
    expect(fmt(col('duration', { unit: 'min' }), 125)).toBe('2h 05m')
    expect(fmt(col('duration', { unit: 'ms' }), 1500)).toBe('1.5 s')
    expect(fmt(col('duration'), 0)).toBe('0 s')
    expect(fmt(col('bytes'), 512)).toBe('512 B')
    expect(fmt(col('bytes'), 1234)).toBe('1.2 kB')
    expect(fmt(col('bytes', { unit: 'kB' }), 3400)).toBe('3.4 MB')
  })
  test('the unit is picked after rounding', () => {
    expect(fmt(col('bytes'), 999_999)).toBe('1 MB')
    expect(fmt(col('bytes'), 999_949)).toBe('999.9 kB')
    expect(fmt(col('bytes'), 999_999_999)).toBe('1 GB')
    expect(fmt(col('bytes'), -999_999)).toBe('−1 MB')
    expect(fmt(col('duration'), 59.96)).toBe('1m 0s')
    expect(fmt(col('duration'), 59.94)).toBe('59.9 s')
    expect(fmt(col('duration'), 0.9996)).toBe('1 s')
    expect(fmt(col('duration'), 0.0004)).toBe('0.4 ms')
    expect(fmt(col('duration'), 3599.7)).toBe('1h 00m')
  })
  test('text kinds print as written; an empty cell is empty', () => {
    expect(fmt(col('version'), '1.2.3')).toBe('1.2.3')
    expect(fmt(col('date'), '2026-10-21')).toBe('2026-10-21')
    expect(data.format(col('text'), undefined)).toBe('')
  })
  test('a delta has a sign, a unit and a way', () => {
    const lower = col('delta', { unit: 's', better: 'lower' })
    expect(data.delta(lower, 1.2)).toEqual({ text: '+1.2 s', way: 'worse', tone: 'warn' })
    expect(data.delta(lower, -1)).toEqual({ text: '−1 s', way: 'better', tone: 'ok' })
    expect(data.delta(lower, 0)).toEqual({ text: 'no change', way: 'none', tone: 'skip' })
    expect(data.delta(col('delta', { unit: '%' }), 2).text).toBe('+2 pp')
    expect(data.delta(col('delta'), 2).way).toBe('none')
  })
  test('state words: the block map first, then the built-in words', () => {
    expect(data.toneOf('pass')).toBe('ok')
    expect(data.toneOf('fail')).toBe('bad')
    expect(data.toneOf('pass', { pass: 'warn' })).toBe('warn')
    expect(data.toneOf('upgraded')).toBeUndefined()
    expect(data.toneOf('constructor')).toBeUndefined()
  })
})

describe('data: sort, tally, cells', () => {
  test('written order without sort; numbers as numbers; empty last; ties keep order', () => {
    const b = tests()
    expect(data.sortRows(b).map((r) => r.id)).toEqual(['unit', 'e2e', 'fuzz'])
    const asc = data.sortRows({ ...b, sort: { column: 'time' } }).map((r) => r.id)
    expect(asc).toEqual(['unit', 'e2e', 'fuzz'])
    const desc = data.sortRows({ ...b, sort: { column: 'time', order: 'desc' } }).map((r) => r.id)
    expect(desc).toEqual(['e2e', 'unit', 'fuzz'])
  })
  test('state columns sort bad first', () => {
    expect(data.sortRows({ ...tests(), sort: { column: 'result' } }).map((r) => r.id)).toEqual([
      'e2e',
      'unit',
      'fuzz',
    ])
  })
  test('tally counts words in first-seen order', () => {
    expect(data.tally(tests(), 'result')).toEqual([
      { word: 'pass', n: 1, tone: 'ok' },
      { word: 'fail', n: 1, tone: 'bad' },
      { word: 'skip', n: 1, tone: 'skip' },
    ])
  })
  test('every row has a cell id per column', () => {
    expect(data.cellIds(tests())).toHaveLength(12)
    expect(data.cellIds(tests())).toContain('fuzz.change')
  })
})

describe('check', () => {
  test('a good table passes', () => {
    expect(checkDoc(doc(tests()))).toEqual([])
  })
  const errs = (over: Partial<TableBlock>) => table.check(tests(over), 'blocks[0]')
  test('kinds, units and better name the allowed values', () => {
    expect(errs({ columns: [col('money' as never)] }).join()).toContain(
      'text, number, percent, duration, bytes, delta',
    )
    expect(errs({ columns: [col('duration', { unit: 'days' })] }).join()).toContain('s, ms, min, h')
    expect(errs({ columns: [col('number', { better: 'lower' })] }).join()).toContain(
      'only for a delta',
    )
    expect(errs({ columns: [col('delta', { better: 'up' as never })] }).join()).toContain(
      'higher, lower, none',
    )
    expect(errs({ columns: [col('text', { id: 'a.b' })] }).join()).toContain('no dot')
  })
  test('cells: a known column, a number for numeric kinds, a word with a tone', () => {
    const b = tests()
    b.rows[0]!.cells = { nope: 1, time: 'slow', result: 'upgraded', suite: true as never }
    const e = table.check(b, 'at').join('\n')
    expect(e).toContain('`cells.nope` names no column; use one of: suite, result, time, change')
    expect(e).toContain('`cells.time` must be a number (duration column)')
    expect(e).toContain('"upgraded" has no tone; use one of: ok, pass, valid')
    expect(e).toContain('`cells.suite` must be a string or a number')
    expect(table.check(tests({ states: { upgraded: 'ok' } }), 'at')).toEqual([])
  })
  test('states map to tones; dates and links are checked', () => {
    expect(errs({ states: { a: 'great' as never } }).join()).toContain('ok, warn, bad, skip')
    const b = tests({ columns: [col('date', { id: 'd' }), col('link', { id: 'l' })] })
    b.rows = [{ id: 'r', cells: { d: 'soon', l: 'javascript:alert(1)' } }]
    const e = table.check(b, 'at').join('\n')
    expect(e).toContain('YYYY-MM-DD')
    expect(e).toContain('the link must be an http or https link')
    b.rows = [{ id: 'r', cells: { d: '2026-10-21T09:30' }, href: 'ftp://x' }]
    expect(table.check(b, 'at').join()).toContain('`href` must be')
  })
  test('a date must be a real day and time', () => {
    const b = tests({ columns: [col('date', { id: 'd' })] })
    delete b.tally
    const bad = (d: string) => {
      b.rows = [{ id: 'r', cells: { d } }]
      return table.check(b, 'at').join()
    }
    for (const d of [
      '2026-13-45',
      '2026-02-30',
      '2025-02-29',
      '2026-10-21T24:00',
      '2026-10-21T09:60',
    ])
      expect(bad(d), d).toContain('YYYY-MM-DD')
    for (const d of ['2026-10-21', '2024-02-29', '2026-10-21T23:59:59Z', '2026-10-21T09:30+02:00'])
      expect(bad(d), d).toBe('')
  })
  test('a note is read with its cell; a delta shows its sign, not an arrow', () => {
    const html = table.render(tests()).left
    expect(html).toContain('aria-describedby="note-e2e.change"')
    expect(html).toContain('id="note-e2e.change">retries</span>')
    expect(html).toContain('+6 s')
    expect(html).not.toMatch(/[▲▼]/)
    expect(table.markdown(tests())).not.toMatch(/[▲▼]/)
  })
  test('tally, sort, layout and groups', () => {
    expect(errs({ tally: 'time' }).join()).toContain('state columns: result')
    expect(errs({ sort: { column: 'nope' } }).join()).toContain('use one of: suite')
    expect(errs({ sort: { column: 'time', order: 'up' as never } }).join()).toContain('asc or desc')
    expect(errs({ layout: 'grid' as never }).join()).toContain('table or fields')
    const e = errs({
      groups: [
        { id: 'g1', title: 'A', rows: ['unit', 'nope'] },
        { id: 'g2', title: 'B', rows: ['unit'] },
      ],
    }).join('\n')
    expect(e).toContain('"nope" is not a row id')
    expect(e).toContain('row "unit" is already in a group')
    expect(e).toContain('not in a group: e2e, fuzz')
  })
  test('needs a column and a row; the shape rejects wrong types', () => {
    expect(errs({ columns: [], rows: [] }).slice(0, 2)).toEqual([
      'blocks[0]: needs at least one column',
      'blocks[0]: needs at least one row',
    ])
    expect(checkDoc(doc({ ...tests(), rows: 'x' as never }))).not.toEqual([])
  })
})

describe('render', () => {
  test('states and deltas carry words, not colour alone; numbers align right', () => {
    const { left } = table.render(tests())
    expect(left).toContain(
      '<span class="chip tone-bad"><span aria-hidden="true">✕</span> fail</span>',
    )
    expect(left).toContain('<span class="sr-only"> worse</span>')
    expect(left).toContain('<span class="sr-only"> better</span>')
    expect(left).toContain('<th scope="col" class="al-r">Time</th>')
    expect(left).toContain('<p class="dt-tally">')
    expect(left).toContain('1 fail</span>')
  })
  test('rows and cells are nodes; the row name selects the row', () => {
    const { left, sections, titles, within } = table.render(tests())
    expect(left).toContain('<tr data-node="e2e" aria-controls="more-e2e"><th scope="row">e2e</th>')
    expect(left).toContain('data-node="e2e.time"')
    expect(left).toContain('title="retries"')
    expect(sections.map((s) => s.id)).toEqual(['unit', 'e2e', 'fuzz'])
    expect(sections[1]!.html).toContain('Times out.')
    expect(titles!['e2e.time']).toBe('e2e · Time')
    expect(within!['e2e.time']).toBe('e2e')
  })
  test('a row with details or a note folds them in a full-width row under it', () => {
    const { left, sections } = table.render(tests())
    expect(left).toContain(
      '</tr><tr class="more-row"><td colspan="4"><!--more:e2e--></td></tr><tr data-node="fuzz">',
    )
    // A row with nothing beyond its cells has no fold.
    expect(left.match(/more-row/g)).toHaveLength(1)
    expect(sections.map((s) => !!s.html)).toEqual([false, true, false])
    // The fold holds the details and the notes, not the cells the row already shows.
    expect(sections[1]!.html).toBe(
      '<h2>e2e</h2><p>Times out.</p><ul class="cells"><li><b>vs main</b> retries</li></ul>',
    )
    const page = renderDoc(doc(tests()))
    expect(page).toMatch(/<tr class="more-row"><td colspan="4"><details class="more" id="more-e2e"/)
    expect(page).not.toContain('class="mores"')
    const fields = table.render(tests({ layout: 'fields' })).left
    expect(fields).toContain('</dl><!--more:e2e--><dl data-node="fuzz">')
  })
  test('percent bars, code, links, and escaping', () => {
    const b: TableBlock = {
      id: 't',
      type: 'table',
      columns: [
        col('code', { id: 'pkg' }),
        col('percent', { id: 'cov' }),
        col('link', { id: 'log' }),
        col('state', { id: 's' }),
      ],
      rows: [
        {
          id: 'r',
          cells: {
            pkg: '<lib>',
            cov: 91.2,
            log: 'https://ci.test/1',
            s: { value: 'pass', href: 'https://ci.test/2' },
          },
          href: 'docs/x.md',
        },
      ],
    }
    const { left } = table.render(b)
    expect(left).toContain('<code>&lt;lib&gt;</code>')
    expect(left).toContain('style="width:91.2%"')
    expect(left).toContain('>ci.test/1</a>')
    expect(left).toContain('href="https://ci.test/2"')
    expect(left).toContain('aria-label="Open &lt;lib&gt;"')
  })
  test('groups head their rows; sort orders within a group', () => {
    const b = tests({
      groups: [
        { id: 'g-fast', title: 'Fast', rows: ['unit', 'fuzz'] },
        { id: 'g-slow', title: 'Slow', rows: ['e2e'] },
      ],
      sort: { column: 'result' },
    })
    const { left, sections } = table.render(b)
    expect(sections.map((s) => s.id)).toEqual(['g-fast', 'unit', 'fuzz', 'g-slow', 'e2e'])
    expect(left).toContain(
      '<tr data-node="g-fast"><th class="dt-group" scope="rowgroup" colspan="4">Fast</th></tr>',
    )
    expect(checkDoc(doc(b))).toEqual([])
  })
  test('fields layout: label and value pairs, the label selects the row', () => {
    const { left } = table.render(tests({ layout: 'fields' }))
    expect(left).toContain(
      '<dl data-node="unit"><dt>Suite</dt><dd data-node="unit.suite">unit</dd>',
    )
    expect(left).not.toContain('<table')
  })
  test('fields layout: the row link shows beside the first value', () => {
    const b = tests({ layout: 'fields' })
    b.rows[1]!.href = 'https://ci.test/e2e'
    const { left } = table.render(b)
    expect(left).toContain(
      '<dd data-node="e2e.suite">e2e <a href="https://ci.test/e2e" target="_blank" rel="noopener" aria-label="Open e2e">↗</a></dd>',
    )
  })
  test('a row with a fold names it with aria-controls; a row without has none', () => {
    const { left } = table.render(tests())
    expect(left).toContain('<tr data-node="e2e" aria-controls="more-e2e">')
    expect(left).toContain('<tr data-node="unit">')
    const fields = table.render(tests({ layout: 'fields' })).left
    expect(fields).toContain('<dl data-node="e2e" aria-controls="more-e2e">')
  })
  test('a fold that holds only the source is labelled Source', () => {
    const b = tests()
    b.rows[0]!.source = { uri: 'src/a.ts' }
    const page = renderDoc(doc(b))
    expect(page).toMatch(
      /<details class="more" id="more-unit" data-more="unit"><summary><span class="more-l">Source<\/span>/,
    )
    expect(page).toMatch(
      /<details class="more" id="more-e2e" data-more="e2e"><summary><span class="more-l">More<\/span>/,
    )
  })
  test('a page with a table carries its styles; one without carries none', () => {
    expect(renderDoc(doc(tests()))).toContain('.dt-bar')
    const plain = renderDoc({
      id: 'p',
      title: 'P',
      created: '2026-10-21',
      blocks: [{ id: 'x', type: 'prose', text: 'hi' }],
    })
    expect(plain).not.toContain('.dt-bar')
  })
})

describe('markdown', () => {
  test('a table with marks, signed deltas and right-aligned numbers; details after', () => {
    const md = noIds(table.markdown(tests()))
    expect(md).toContain('1 pass · 1 fail · 1 skip')
    expect(md).toContain('| Suite | Result | Time | vs main |\n| --- | --- | --: | --: |')
    expect(md).toContain('| e2e | ✕ fail | 1m 21s | +6 s (worse) |')
    expect(md).toContain('- **e2e**: Times out.')
    expect(md).toContain('- **e2e · vs main**: retries')
    expect(noIds(renderMarkdown(doc(tests())))).toContain('| unit | ✓ pass |')
  })
  test('fields as a list; links as markdown links', () => {
    const b: TableBlock = {
      id: 't',
      type: 'table',
      layout: 'fields',
      columns: [col('link', { id: 'l', title: 'Home' })],
      rows: [{ id: 'r', cells: { l: { value: 'Site', href: 'https://x.test/a b' } } }],
    }
    expect(noIds(table.markdown(b))).toBe('- **Home**: [Site](https://x.test/a%20b)')
  })
})

describe('item ids and edits', () => {
  test('rows are items, and every cell is an item at cells.<column id>', () => {
    const index = indexItems(doc(tests()))
    expect(index.byId.get('e2e')).toMatchObject({ kind: 'row', parent: 'tests' })
    expect(index.byId.get('e2e.time')).toMatchObject({
      kind: 'cell',
      parent: 'e2e',
      path: ['blocks', 0, 'rows', 1, 'cells', 'time'],
    })
    // A cell with no value is still an item, at the place a value would go.
    expect(index.byId.get('fuzz.time')?.path).toEqual(['blocks', 0, 'rows', 2, 'cells', 'time'])
  })
  test('set value replaces a bare cell or fills an empty one; another field makes it an object', () => {
    const d = doc(tests())
    const r = applyOps(d, [
      { kind: 'doc.set', item: 'unit.time', path: 'value', value: 13 },
      { kind: 'doc.set', item: 'fuzz.time', path: 'value', value: 2 },
      { kind: 'doc.set', item: 'unit.result', path: 'note', value: 'flaky once' },
      { kind: 'doc.set', item: 'e2e.change', path: 'value', value: 5 },
    ])
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const rows = (r.doc.blocks[0] as TableBlock).rows
    expect(rows[0]!.cells.time).toBe(13)
    expect(rows[2]!.cells.time).toBe(2)
    expect(rows[0]!.cells.result).toEqual({ value: 'pass', note: 'flaky once' })
    expect(rows[1]!.cells.change).toEqual({ value: 5, note: 'retries' })
  })
  test('a bad value fails check; a new column may add cells; dropping one is refused', () => {
    expect(
      applyOps(doc(tests()), [{ kind: 'doc.set', item: 'unit.time', path: 'value', value: 'x' }])
        .ok,
    ).toBe(false)
    const cols = [...tests().columns, { id: 'owner', title: 'Owner' }]
    expect(
      applyOps(doc(tests()), [{ kind: 'doc.set', item: 'tests', path: 'columns', value: cols }]).ok,
    ).toBe(true)
    const r = applyOps(doc(tests()), [
      { kind: 'doc.set', item: 'tests', path: 'columns', value: tests().columns.slice(0, 3) },
    ])
    expect(r).toMatchObject({ ok: false, code: 'id-permanent' })
  })
  test('a cell cannot move or go', () => {
    expect(applyOps(doc(tests()), [{ kind: 'doc.del', item: 'unit.time' }])).toMatchObject({
      ok: false,
      message: '"unit.time" is not in a list; it cannot move or go',
    })
  })
  test('every edit command gives a clear refusal for a cell with no value', () => {
    const d = doc(tests())
    const run = (op: DocOp) => applyOps(d, [op])
    // fuzz.time is empty: no object to edit.
    expect(run({ kind: 'doc.set', item: 'fuzz.time', path: 'note', value: 'x' })).toMatchObject({
      ok: false,
      code: 'check-failed',
      message: expect.stringContaining('`value` is required'),
    })
    expect(run({ kind: 'doc.set', item: 'fuzz.time', path: 'a.b', value: 1 })).toMatchObject({
      ok: false,
      code: 'unknown-field',
    })
    expect(run({ kind: 'doc.del', item: 'fuzz.time' })).toMatchObject({
      ok: false,
      code: 'not-in-a-list',
    })
    expect(run({ kind: 'doc.move', item: 'fuzz.time', after: 'unit.time' })).toMatchObject({
      ok: false,
      code: 'not-in-a-list',
    })
    expect(
      run({ kind: 'doc.add', item: 'zz', parent: 'fuzz.time', value: { id: 'zz' } }),
    ).toMatchObject({ ok: false })
    expect(run({ kind: 'doc.set', item: 'fuzz.time', path: 'value', value: 3 }).ok).toBe(true)
  })
  test('get and set reach a cell through the CLI', async () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'parley-table-edit-')))
    try {
      mkdirSync(join(dir, 'docs', 'parley'), { recursive: true })
      const file = join(dir, 'docs', 'parley', 'd.json')
      writeFileSync(file, JSON.stringify(doc(tests())))
      let out = ''
      const ctx = () =>
        ({
          cwd: dir,
          env: { PARLEY_HINTS: '0' },
          io: { stdout: (s: string) => (out += s), stderr: () => {} },
        }) as unknown as CliContext
      expect(get(['d', 'e2e.time', '--json'], ctx())).toBe(0)
      expect(JSON.parse(out).item).toMatchObject({ kind: 'cell', fields: { value: 81 } })
      expect(await set(['d', 'e2e.time', 'value:=75'], ctx())).toBe(0)
      const saved = JSON.parse(readFileSync(file, 'utf8')) as ParleyDoc
      expect(valueAt(saved, ['blocks', 0, 'rows', 1, 'cells', 'time'])).toBe(75)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
