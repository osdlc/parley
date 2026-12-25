/**
 * Regions the agent marks on a figure or on a shot in a story block: the shape, the `check` rules,
 * the node ids, and the page the server draws.
 */
import { describe, expect, test } from 'vitest'

import { checkDoc, compose, type ParleyDoc } from '../src/lib/compose.ts'
import { renderMarkdown } from '../src/lib/markdown.ts'

const region = (id: string, box = { x: 0.1, y: 0.2, w: 0.3, h: 0.4 }, over = {}) => ({
  id,
  title: `Title ${id}`,
  box,
  ...over,
})
const figure = (regions: unknown, over: Record<string, unknown> = {}) => ({
  type: 'figure',
  id: 'mock',
  src: 'x/a.png',
  alt: 'A mockup',
  regions,
  ...over,
})
const doc = (blocks: unknown[], over: Record<string, unknown> = {}): ParleyDoc =>
  ({ id: 'd', title: 'D', created: '2026-10-21', blocks, ...over }) as ParleyDoc

describe('figure regions: check', () => {
  test('a well-formed list passes', () => {
    expect(checkDoc(doc([figure([region('a'), region('b', { x: 0, y: 0, w: 1, h: 1 })])]))).toEqual(
      [],
    )
  })

  test.each([
    ['past the right edge', { x: 0.8, y: 0, w: 0.3, h: 0.1 }, 'must lie inside the image'],
    ['past the bottom edge', { x: 0, y: 0.95, w: 0.1, h: 0.1 }, 'must lie inside the image'],
    ['a negative origin', { x: -0.1, y: 0, w: 0.2, h: 0.2 }, 'must lie inside the image'],
    ['percent instead of fractions', { x: 10, y: 20, w: 30, h: 40 }, 'must lie inside the image'],
    ['zero width', { x: 0.1, y: 0.1, w: 0, h: 0.2 }, 'width and a height above 0'],
    ['zero height', { x: 0.1, y: 0.1, w: 0.2, h: 0 }, 'width and a height above 0'],
  ])('rejects a box with %s', (_name, box, message) => {
    const errors = checkDoc(doc([figure([region('a', box)])]))
    expect(errors).toHaveLength(1)
    expect(errors[0]).toContain(message)
    expect(errors[0]).toContain('regions[0]')
  })

  test('rejects a duplicate region id once, naming the id', () => {
    const errors = checkDoc(doc([figure([region('a'), region('a')])]))
    expect(errors).toHaveLength(1)
    expect(errors[0]).toContain('region id "a" is listed twice')
  })

  test('rejects an id with a dot, since the dot joins owner and region', () => {
    const errors = checkDoc(doc([figure([region('a.b')])]))
    expect(errors.join('\n')).toContain('lower case letters, digits and dashes')
  })

  test('rejects a missing box or title through the shape', () => {
    const errors = checkDoc(doc([figure([{ id: 'a', title: 'A' }])]))
    expect(errors.join('\n')).toContain('`box` is required')
  })

  test('a region node id that another node already uses is an error', () => {
    const errors = checkDoc(
      doc([figure([region('a')]), { type: 'prose', id: 'mock.a', text: 'x' }]),
    )
    expect(errors.join('\n')).toContain('id "mock.a" is already used')
  })
})

describe('figure regions: page', () => {
  const page = compose(
    doc([figure([region('a', undefined, { detail: 'Look **here**.' }), region('b')])]),
  )

  test('each region is a selectable node over the image', () => {
    const left = page.left
    expect(left).toContain('<span class="fig-stage"><img')
    expect(left).toContain('data-node="mock.a"')
    expect(left).toContain('data-node="mock.b"')
    expect(left).toContain('style="left:10%;top:20%;width:30%;height:40%"')
    expect(left).toContain('role="button" aria-label="Region 1: Title a"')
  })

  test('the nodes have titles and sit within the figure section', () => {
    expect(page.titles!['mock.a']).toBe('Title a')
    expect(page.nav.map((s) => s.id)).toEqual(['mock'])
    expect(page.nav[0]!.html).toContain('data-node="mock.a"')
    expect(page.nav[0]!.html).toContain('<strong>here</strong>')
  })

  test('a figure with no regions is drawn as before', () => {
    const plain = compose(doc([figure(undefined)]))
    expect(plain.left).not.toContain('rg-layer')
    expect(plain.left).not.toContain('fig-stage')
  })

  test('the markdown export lists the regions with their node ids', () => {
    const md = renderMarkdown(doc([figure([region('a', undefined, { detail: 'Look here.' })])]))
    expect(md).toContain('1. **Title a** <!-- parley:item mock.a -->: Look here.')
  })

  test('a question about a region sits under the figure section', () => {
    const d = doc([figure([region('a')])], {
      questions: [{ id: 'q', kind: 'text', prompt: 'Is this right?', about: 'mock.a' }],
    })
    const p = compose(d)
    expect(p.questions[0]).toMatchObject({ place: 'section', section: 'mock' })
  })
})

describe('the crops folder', () => {
  test('a figure may not point into x/crops/, which holds the viewer snapshots', () => {
    const errors = checkDoc(doc([figure(undefined, { src: 'x/crops/demo/c0.png' })]))
    expect(errors.join('\n')).toContain('`src` must be')
  })
})

describe('shot regions in a story block', () => {
  const shot = (over: Record<string, unknown> = {}) => ({
    id: 'alt',
    path: 'x/a.png',
    regions: [region('top')],
    ...over,
  })
  const story = (shots: unknown[]) => ({ type: 'story', id: 'states', shots })

  test('a shot with an id and regions passes and draws its boxes', () => {
    const d = doc([story([shot()])])
    expect(checkDoc(d)).toEqual([])
    const page = compose(d)
    expect(page.left).toContain('data-node="alt.top"')
    expect(page.titles!['alt.top']).toBe('Title top')
    expect(page.nav[0]!.html).toContain('data-node="alt.top"')
  })

  test('regions need an id on the shot', () => {
    const errors = checkDoc(doc([story([shot({ id: undefined })])]))
    expect(errors.join('\n')).toContain('need an `id` on the shot')
  })

  test('regions on a video are rejected', () => {
    const errors = checkDoc(doc([story([shot({ path: 'x/a.webm' })])]))
    expect(errors.join('\n')).toContain('cannot mark a video')
  })

  test('two shots with one id are an error', () => {
    const errors = checkDoc(doc([story([shot(), shot({ path: 'x/b.png' })])]))
    expect(errors.join('\n')).toContain('id "alt" is already used')
  })

  test('regions on a shot in a question are rejected: only a story block draws them', () => {
    const d = doc([{ type: 'prose', id: 'p', text: 'x' }], {
      questions: [{ id: 'q', kind: 'text', prompt: 'P?', shots: [shot()] }],
    })
    expect(checkDoc(d).join('\n')).toContain('work in a `story` block only')
  })
})
