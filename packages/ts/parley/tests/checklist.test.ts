/** The `checklist` block: roll-up, check, render, markdown and item ids. */
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { CliContext } from '@osdlc/cli-tool'
import { describe, expect, test } from 'vitest'

import { add, set } from '../src/commands/edit.ts'

import * as checklist from '../src/blocks/checklist.ts'
import type { ChecklistBlock, ChecklistItem } from '../src/blocks/types.ts'
import { checkDoc, renderDoc, type ParleyDoc } from '../src/lib/compose.ts'
import { indexItems } from '../src/lib/items.ts'
import { renderMarkdown } from '../src/lib/markdown.ts'
import { noIds } from './md-ids.ts'

const it = (id: string, over: Partial<ChecklistItem> = {}): ChecklistItem => ({
  id,
  title: `Item ${id}`,
  ...over,
})
const flat = (...items: ChecklistItem[]): ChecklistBlock => ({ id: 'c', type: 'checklist', items })
const grouped = (over: Partial<ChecklistBlock> = {}): ChecklistBlock => ({
  id: 'c',
  type: 'checklist',
  groups: [
    {
      id: 'g1',
      title: 'Alpha',
      target: '2026-10-31',
      items: [it('a', { state: 'done' }), it('b')],
    },
    { id: 'g2', title: 'Beta', items: [it('c', { state: 'skip' })] },
  ],
  ...over,
})
const doc = (b: ChecklistBlock): ParleyDoc => ({
  id: 'd',
  title: 'D',
  created: '2026-10-21',
  blocks: [b],
})

describe('rollup', () => {
  test('weighted share of done; todo is the default state', () => {
    const r = checklist.rollup([
      it('a', { state: 'done', weight: 3 }),
      it('b'),
      it('c', { state: 'doing' }),
    ])
    expect(r.pct).toBe(60)
    expect(r.count).toMatchObject({ done: 1, todo: 1, doing: 1 })
  })
  test('a skipped item is left out', () => {
    const r = checklist.rollup([it('a', { state: 'done' }), it('b', { state: 'skip' })])
    expect(r.pct).toBe(100)
    expect(r.counted).toBe(1)
  })
  test('nothing counted is n/a, and 100 shows only when all is done', () => {
    expect(checklist.rollup([it('a', { state: 'skip' })]).pct).toBeUndefined()
    const many = Array.from({ length: 300 }, (_, i) => it(`i${i}`, { state: i ? 'done' : 'todo' }))
    expect(checklist.rollup(many).pct).toBe(99)
  })
  test('blocked counts in the total but not as done', () => {
    expect(checklist.rollup([it('a', { state: 'done' }), it('b', { state: 'blocked' })]).pct).toBe(
      50,
    )
  })
})

describe('check', () => {
  test('a good block passes, flat or grouped', () => {
    expect(checkDoc(doc(flat(it('a'))))).toEqual([])
    expect(checkDoc(doc(grouped()))).toEqual([])
    expect(checkDoc(doc(grouped({ layout: 'progress' })))).toEqual([])
  })
  test('needs items or groups, not both', () => {
    expect(checklist.check({ id: 'c', type: 'checklist' }, 'at')[0]).toContain(
      'needs `items` or `groups`',
    )
    expect(checklist.check({ ...grouped(), items: [it('z')] }, 'at')[0]).toContain('not both')
    expect(checklist.check(flat(), 'at')[0]).toContain('at least one')
  })
  test('an unknown state names the allowed values', () => {
    const [e] = checklist.check(flat(it('a', { state: 'wip' as never })), 'blocks[0]')
    expect(e).toContain('blocks[0]')
    expect(e).toContain('todo, doing, done, blocked or skip')
  })
  test('weight above 0, a usable href, a dated target, a layout that fits', () => {
    expect(checklist.check(flat(it('a', { weight: 0 })), 'at')[0]).toContain('above 0')
    expect(checklist.check(flat(it('a', { href: 'javascript:alert(1)' })), 'at')[0]).toContain(
      'href',
    )
    const g = grouped()
    g.groups![0]!.target = 'soon'
    expect(checklist.check(g, 'at')[0]).toContain('YYYY-MM-DD')
    expect(checklist.check(flat(it('a')), 'at')).toEqual([])
    expect(checklist.check({ ...flat(it('a')), layout: 'progress' }, 'at')[0]).toContain('groups')
    expect(checklist.check({ ...flat(it('a')), layout: 'wall' as never }, 'at')[0]).toContain(
      'list, progress or board',
    )
  })
  test('the shape rejects a wrong type before check runs', () => {
    expect(checkDoc(doc({ ...flat(), items: 'x' as never }))).not.toEqual([])
  })
})

describe('render', () => {
  test('a group shows its percent, a bar with a text alternative, and a total', () => {
    const { left, sections } = checklist.render(grouped())
    expect(left).toContain('50% done')
    expect(left).toContain('role="img" aria-label="Alpha: 50% done (1 done, 1 todo)"')
    expect(left).toContain('<h3>Total</h3>')
    expect(left).toContain('target 2026-10-31')
    expect(sections.map((s) => s.id)).toEqual(['g1', 'a', 'b', 'g2', 'c'])
  })
  test('every item row prints its state word', () => {
    const { left } = checklist.render(
      flat(it('a', { state: 'blocked' }), it('b', { state: 'done' })),
    )
    expect(left).toContain('blocked</span>')
    expect(left).toContain('done</span>')
    expect(left).toContain('data-node="a"')
  })
  test('progress layout draws bars only, but items keep their sections', () => {
    const { left, sections } = checklist.render(grouped({ layout: 'progress' }))
    expect(left).not.toContain('class="row')
    expect(sections.map((s) => s.id)).toContain('a')
  })
  test('text is escaped and a bad link is not drawn as one', () => {
    const { left } = checklist.render(
      flat(it('a', { title: '<b>x</b>', evidence: '<i>', href: 'javascript:x' })),
    )
    expect(left).not.toContain('<b>x')
    expect(left).not.toContain('javascript:')
  })
  test('a weight that is not a number is escaped', () => {
    const { left } = checklist.render(flat(it('a', { weight: '<i onx=1>' as never })))
    expect(left).not.toContain('<i onx')
  })
  test('a page with the block carries its styles; one without carries none', () => {
    expect(renderDoc(doc(flat(it('a'))))).toContain('.q-progress')
    const plain = renderDoc({
      id: 'p',
      title: 'P',
      created: '2026-10-21',
      blocks: [{ id: 'x', type: 'prose', text: 'hi' }],
    })
    expect(plain).not.toContain('.q-progress')
  })
})

describe('markdown and item ids', () => {
  test('grouped: a table with one row per group and a total, then each group', () => {
    const md = noIds(checklist.markdown(grouped()))
    expect(md).toContain('| Group | Done | Items | Target |')
    expect(md).toContain('| Alpha | 50% | 1 of 2 done | 2026-10-31 |')
    expect(md).toContain('| Beta | n/a | 0 of 0 done, 1 skipped |  |')
    expect(md).toContain('| Total | 50% |')
    expect(md).toContain('- [x] Item a')
    expect(renderMarkdown(doc(grouped()))).toContain('Alpha')
  })
  test('progress layout is the table alone', () => {
    expect(checklist.markdown(grouped({ layout: 'progress' }))).not.toContain('- [')
  })
  test('flat: task list lines', () => {
    expect(
      noIds(checklist.markdown(flat(it('a', { state: 'done' }), it('b', { state: 'doing' })))),
    ).toBe('- [x] Item a\n- [ ] Item b _(doing)_')
  })
  test('groups and items are addressable', () => {
    const index = indexItems(doc(grouped()))
    for (const id of ['g1', 'a', 'b', 'g2', 'c']) expect(index.byId.has(id)).toBe(true)
    expect(index.byId.get('a')?.parent).toBe('g1')
  })
})

describe('edit commands reach groups and items', () => {
  test('add --in a group, set on a group and on an item', async () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'parley-checklist-edit-')))
    try {
      mkdirSync(join(dir, 'docs', 'parley'), { recursive: true })
      const file = join(dir, 'docs', 'parley', 'd.json')
      writeFileSync(file, JSON.stringify(doc(grouped())))
      const ctx = () =>
        ({ cwd: dir, env: {}, io: { stdout: () => {}, stderr: () => {} } }) as unknown as CliContext
      expect(await add(['d', '--in', 'g1', 'id=z', 'title=New one', 'state=doing'], ctx())).toBe(0)
      expect(await set(['d', 'g1', 'target=2026-12-01'], ctx())).toBe(0)
      expect(await set(['d', 'b', 'state=done'], ctx())).toBe(0)
      const g = (JSON.parse(readFileSync(file, 'utf8')) as ParleyDoc).blocks[0] as ChecklistBlock
      expect(g.groups![0]!.target).toBe('2026-12-01')
      expect(g.groups![0]!.items.map((i) => [i.id, i.state])).toEqual([
        ['a', 'done'],
        ['b', 'done'],
        ['z', 'doing'],
      ])
      expect(await set(['d', 'b', 'state=wip'], ctx())).not.toBe(0)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
