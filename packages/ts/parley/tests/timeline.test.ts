/** The `timeline` block: dates, check rules, grouping and order, items and markdown. */
import { describe, expect, test } from 'vitest'

import type { TimelineBlock, TimelineEvent } from '../src/blocks/types.ts'
import { instant, render } from '../src/blocks/timeline.ts'
import { checkDoc, renderDoc, type ParleyDoc } from '../src/lib/compose.ts'
import { applyOps } from '../src/lib/edit.ts'
import { indexItems } from '../src/lib/items.ts'
import { renderMarkdown } from '../src/lib/markdown.ts'

const events: TimelineEvent[] = [
  { id: 'e2', at: '2026-10-12T09:20Z', lane: 'sam', title: 'Rollback', tone: 'ok' },
  { id: 'e1', at: '2026-10-12T09:02Z', lane: 'pager', title: 'Alert fires', kind: 'alert' },
  { id: 'e3', at: '2026-10-13', title: 'Review', detail: 'Notes.\n\nMore.' },
]
const block = (over: Partial<TimelineBlock> = {}): TimelineBlock => ({
  id: 'tl',
  type: 'timeline',
  title: 'Outage',
  events,
  ...over,
})
const doc = (b: TimelineBlock): ParleyDoc => ({
  id: 'd',
  title: 'D',
  created: '2026-10-21',
  blocks: [b],
})
const errors = (b: TimelineBlock) => checkDoc(doc(b))
const html = (b: TimelineBlock) => renderDoc(doc(b)).replace(/<(style|script)[\s\S]*?<\/\1>/g, '')
const ids = (h: string) =>
  [...h.matchAll(/class="row tl-item" data-node="([^"]+)"/g)].map((m) => m[1])

describe('instant', () => {
  test('reads dates, times and zones', () => {
    expect(instant('2026-10-12')).toBe(Date.UTC(2026, 9, 12))
    expect(instant('2026-10-12T09:02Z')).toBe(Date.UTC(2026, 9, 12, 9, 2))
    expect(instant('2026-10-12T09:02')).toBe(instant('2026-10-12T09:02Z'))
    expect(instant('2026-10-12T11:02+02:00')).toBe(instant('2026-10-12T09:02Z'))
    expect(instant('2026-10-12T09:02:30.5Z')).toBe(Date.UTC(2026, 9, 12, 9, 2, 30))
  })
  test('refuses what is not a real date', () => {
    for (const bad of [
      '2026-10-12T09:00+15:00',
      '2026-10-12T09:00+02:60',
      'yesterday',
      '2026-02-30',
      '2026-13-01',
      '2026-10-12T24:00Z',
      '2026-10-12 09:00',
      '',
    ])
      expect(instant(bad), bad).toBeUndefined()
  })
})

describe('check', () => {
  test('a javascript: href, an out-of-range zone and an end before at across zones are named', () => {
    const e = errors(
      block({
        events: [
          { id: 'a', at: '2026-10-12', title: 'A', href: 'javascript:alert(1)' },
          { id: 'b', at: '2026-10-12T09:00+99:99', title: 'B' },
          { id: 'c', at: '2026-10-12T09:00Z', end: '2026-10-12T10:00+02:00', title: 'C' },
        ],
      }),
    ).join('\n')
    expect(e).toContain('events[0] (id a): `href` must be an http or https link')
    expect(e).toContain('events[1] (id b): `at` must be a real date')
    expect(e).toContain('events[2] (id c): `end` is before `at`')
  })
  test('a good block passes', () => {
    expect(errors(block())).toEqual([])
  })
  test('needs events', () => {
    expect(errors(block({ events: [] })).join()).toContain('needs at least one event')
  })
  test('names a bad at, a bad end and an end before at', () => {
    const e = errors(
      block({
        events: [
          { id: 'a', at: '2026-02-30', title: 'A' },
          { id: 'b', at: '2026-10-12', end: 'later', title: 'B' },
          { id: 'c', at: '2026-10-12T10:00Z', end: '2026-10-12T09:00Z', title: 'C' },
        ],
      }),
    )
    expect(e).toHaveLength(3)
    expect(e[0]).toContain('events[0] (id a): `at` must be a real date')
    expect(e[1]).toContain('`end` must be a real date')
    expect(e[2]).toContain('`end` is before `at`')
  })
  test('tone, kinds, lanes and href name the allowed values', () => {
    const e = errors(
      block({
        lanes: ['sam', 'sam'],
        kinds: { x: 'red' as never },
        events: [
          {
            id: 'a',
            at: '2026-10-12',
            title: 'A',
            tone: 'red' as never,
            lane: 'bob',
            href: 'ftp://x',
          },
        ],
      }),
    ).join('\n')
    expect(e).toContain('lane "sam" is listed twice')
    expect(e).toContain('`kinds.x` must be ok, warn, bad, skip')
    expect(e).toContain('`tone` must be ok, warn, bad, skip')
    expect(e).toContain('`lane` "bob" is not in `lanes`: sam, sam')
    expect(e).toContain('`href` must be an http or https link')
  })
  test('with group on one event, every event needs one', () => {
    const e = errors(
      block({
        events: [
          { id: 'a', at: '2026-10-12', title: 'A', group: 'v1' },
          { id: 'b', at: '2026-10-12', title: 'B' },
        ],
      }),
    )
    expect(e).toHaveLength(1)
    expect(e[0]).toContain('events[1] (id b): with `group` on any event, every event needs one')
  })
})

describe('render', () => {
  test('lists events in time order under their day, with the clock alone', () => {
    const h = html(block())
    expect(ids(h)).toEqual(['e1', 'e2', 'e3'])
    expect(h).toContain('<h3 class="tl-day">2026-10-12</h3>')
    expect(h).toContain('<h3 class="tl-day">2026-10-13</h3>')
    expect(h).toContain('<time class="tl-at" datetime="2026-10-12T09:02Z">09:02Z</time>')
  })
  test('events at one instant keep the order written', () => {
    const same = ['b', 'a', 'c'].map((id) => ({ id, at: '2026-10-12', title: id }))
    expect(ids(html(block({ events: same })))).toEqual(['b', 'a', 'c'])
  })
  test('groups keep the order they are first written, events sort inside', () => {
    const h = html(
      block({
        events: [
          { id: 'n2', group: 'v2', at: '2026-10-10', title: 'N2' },
          { id: 'o1', group: 'v1', at: '2026-10-02', title: 'O1' },
          { id: 'n1', group: 'v2', at: '2026-10-09', title: 'N1' },
        ],
      }),
    )
    expect(ids(h)).toEqual(['n1', 'n2', 'o1'])
    expect(h.indexOf('>v2<')).toBeLessThan(h.indexOf('>v1<'))
    expect(h).toContain('datetime="2026-10-09">2026-10-09</time>')
  })
  test('a tone shows a glyph and a word, from the event or its kind', () => {
    const h = html(block({ kinds: { alert: 'bad' } }))
    expect(h).toContain(
      '<span class="chip tone-bad"><span aria-hidden="true">✕</span> alert</span>',
    )
    expect(h).toContain('<span class="chip tone-ok"><span aria-hidden="true">✓</span> ok</span>')
  })
  test('an end shows as a range, the day dropped when it is the same', () => {
    const h = html(
      block({
        events: [
          { id: 'a', at: '2026-10-12T09:00Z', end: '2026-10-12T09:30Z', title: 'A' },
          { id: 'b', at: '2026-10-12T10:00Z', end: '2026-10-13T01:00Z', title: 'B' },
        ],
      }),
    )
    expect(h).toContain('09:00Z → 09:30Z')
    expect(h).toContain('10:00Z → 2026-10-13 01:00Z')
  })
  test('hostile text is escaped', () => {
    const h = html(
      block({
        events: [
          { id: 'a', at: '2026-10-12', title: '<img src=x onerror=1>', label: '<b>', lane: '<i>' },
        ],
      }),
    )
    expect(h).not.toContain('<img src=x')
    expect(h).toContain('&lt;img src=x onerror=1&gt;')
    expect(h).not.toContain('<code><b>')
  })
  test('mixed zones keep time order and start a new day heading when the written day changes', () => {
    const mixed = block({
      title: 'Mixed',
      events: [
        { id: 'a', at: '2026-10-12T23:30-05:00', title: 'A' },
        { id: 'b', at: '2026-10-13T02:00Z', title: 'B' },
        { id: 'c', at: '2026-10-12T20:00Z', title: 'C' },
      ],
    })
    const h = html(mixed)
    // 20:00Z, then 02:00Z (the 13th), then 04:30Z (written the 12th again).
    expect(ids(h)).toEqual(['c', 'b', 'a'])
    expect([...h.matchAll(/<h3 class="tl-day">([^<]+)</g)].map((m) => m[1])).toEqual([
      '2026-10-12',
      '2026-10-13',
      '2026-10-12',
    ])
  })
  test('a zone-less time mixed with zoned times is never reordered', () => {
    const h = html(
      block({
        title: 'Mixed',
        events: [
          { id: 'z', at: '2026-10-12T20:00', title: 'Z' },
          { id: 'y', at: '2026-10-12T19:00Z', title: 'Y' },
          { id: 'x', at: '2026-10-13T00:30+02:00', title: 'X' },
        ],
      }),
    )
    // 19:00Z, 20:00 (UTC), then 22:30Z on the 12th (written the 13th).
    expect(ids(h)).toEqual(['y', 'z', 'x'])
  })
  test('a date-only event under a day heading says all day, with no empty time', () => {
    const b = block({
      title: 'Days',
      events: [
        { id: 'd1', at: '2026-10-12', title: 'Whole day' },
        { id: 'd2', at: '2026-10-12T09:00Z', title: 'Timed' },
      ],
    })
    const h = html(b)
    expect(h).toContain('datetime="2026-10-12">all day</time>')
    expect(h).not.toMatch(/<time[^>]*><\/time>/)
    const md = renderMarkdown(doc(b))
    expect(md).toContain('- Whole day')
    expect(md).not.toContain('- `` ')
    expect(md).toContain('- `09:00Z` Timed')
  })
  test('one day already named by the block title gets no heading; threads follow page order', () => {
    expect(html(block())).toContain('<h3 class="tl-day">2026-10-12</h3>')
    expect(html(block({ title: 'Outage 2026-10-12', events: events.slice(0, 2) }))).not.toContain(
      'tl-day',
    )
    const grouped = block({
      events: [
        { id: 'n2', group: 'v2', at: '2026-10-10', title: 'N2' },
        { id: 'o1', group: 'v1', at: '2026-10-02', title: 'O1' },
        { id: 'n1', group: 'v2', at: '2026-10-09', title: 'N1' },
      ],
    })
    expect(render(grouped).sections.map((x) => x.id)).toEqual(['n1', 'n2', 'o1'])
  })
  test('render does not throw on an invalid at', () => {
    expect(() => html(block({ events: [{ id: 'a', at: 'bad', title: 'A' }] }))).not.toThrow()
  })
  test('a markdown title is escaped', () => {
    const md = renderMarkdown(
      doc(
        block({
          events: [
            { id: 'a', at: '2026-10-12', title: 'Fix [x] *now* (y)', href: 'https://example.com' },
          ],
        }),
      ),
    )
    expect(md).toContain('[Fix \\[x\\] \\*now\\* (y)](https://example.com)')
  })
  test('a link title opens the target', () => {
    const h = html(
      block({
        events: [{ id: 'a', at: '2026-10-12', title: 'A', href: 'https://example.com/x' }],
      }),
    )
    expect(h).toContain('<a href="https://example.com/x" target="_blank" rel="noopener">A</a>')
  })
})

describe('items and edits', () => {
  test('each event is an item', () => {
    const idx = indexItems(doc(block()))
    for (const id of ['e1', 'e2', 'e3'])
      expect(idx.byId.get(id), id).toMatchObject({ kind: 'event', block: 'tl' })
  })
  test('set and add work on events', () => {
    const d = doc(block())
    const set = applyOps(d, [{ kind: 'doc.set', item: 'e1', path: 'title', value: 'Paged' }])
    expect(set, JSON.stringify(set)).toMatchObject({ ok: true })
    const add = applyOps(d, [
      {
        kind: 'doc.add',
        item: 'e4',
        parent: 'tl',
        list: 'events',
        value: { id: 'e4', at: '2026-10-14', title: 'Postmortem' },
      },
    ])
    expect(add, JSON.stringify(add)).toMatchObject({ ok: true })
  })
})

describe('markdown', () => {
  test('headings per day, a line per event', () => {
    const md = renderMarkdown(doc(block({ kinds: { alert: 'bad' } })))
    expect(md).toContain('### 2026-10-12')
    expect(md).toContain('- `09:02Z` Alert fires _(pager, alert)_')
    expect(md).toContain('- `09:20Z` Rollback _(sam, ok)_')
  })
})
