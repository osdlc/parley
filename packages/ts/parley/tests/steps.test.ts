/**
 * The `steps` block: the shape, the `check` rules, the node ids (`<block>.<frame>` and
 * `<block>.<frame>.<region>`), the page the server draws and the markdown export.
 */
import { describe, expect, test } from 'vitest'

import { checkDoc, compose, type ParleyDoc } from '../src/lib/compose.ts'
import { questionHash } from '../src/lib/lifecycle.ts'
import { renderMarkdown } from '../src/lib/markdown.ts'
import { indexItems } from '../src/lib/items.ts'

const region = (id: string, over = {}) => ({
  id,
  title: `Title ${id}`,
  box: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 },
  ...over,
})
const frame = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  src: `x/${id}.png`,
  alt: `Alt ${id}`,
  ...over,
})
const steps = (frames: unknown, over: Record<string, unknown> = {}) => ({
  type: 'steps',
  id: 'flow',
  frames,
  ...over,
})
const doc = (blocks: unknown[], over: Record<string, unknown> = {}): ParleyDoc =>
  ({ id: 'd', title: 'D', created: '2026-11-18', blocks, ...over }) as ParleyDoc

describe('steps: check', () => {
  test('a well-formed block passes, with a video and regions', () => {
    const d = doc([
      steps([
        frame('a', { regions: [region('r')], caption: 'A', detail: 'Look.' }),
        frame('b', { src: 'x/b.webm' }),
      ]),
    ])
    expect(checkDoc(d)).toEqual([])
  })

  test('needs at least 2 frames', () => {
    expect(checkDoc(doc([steps([frame('a')])])).join('\n')).toContain('needs at least 2 frames')
    expect(checkDoc(doc([steps([])])).join('\n')).toContain('needs at least 2 frames')
  })

  test('a repeated frame id is reported once, naming the id', () => {
    const errors = checkDoc(doc([steps([frame('a'), frame('a')])]))
    expect(errors.filter((e) => e.includes('frame id "a" is listed twice'))).toHaveLength(1)
  })

  test('a frame id with a dot or capitals is rejected', () => {
    for (const id of ['a.b', 'A']) {
      const errors = checkDoc(doc([steps([frame(id), frame('b')])]))
      expect(errors.join('\n')).toContain('lower case letters, digits and dashes')
    }
  })

  test.each(['/etc/passwd', '../a.png', 'https://e.com/a.png', 'x/crops/a.png'])(
    'rejects the src %s',
    (src) => {
      const errors = checkDoc(doc([steps([frame('a', { src }), frame('b')])]))
      expect(errors.join('\n')).toContain('`src` must be x/<file>')
      expect(errors.join('\n')).toContain('frames[0] (id a)')
    },
  )

  test('rejects regions on a video, once', () => {
    const errors = checkDoc(
      doc([steps([frame('a', { src: 'x/a.mp4', regions: [region('r')] }), frame('b')])]),
    )
    expect(errors.filter((e) => e.includes('cannot mark a video'))).toHaveLength(1)
  })

  test('region problems name the frame', () => {
    const bad = region('r', { box: { x: 0.8, y: 0, w: 0.5, h: 0.1 } })
    const errors = checkDoc(doc([steps([frame('a'), frame('b', { regions: [bad, region('r')] })])]))
    expect(errors).toHaveLength(2)
    expect(errors[0]).toContain('frames[1] (id b).regions[0]')
    expect(errors.join('\n')).toContain('region id "r" is listed twice')
  })

  test('alt is required', () => {
    const errors = checkDoc(doc([steps([{ id: 'a', src: 'x/a.png' }, frame('b')])]))
    expect(errors.join('\n')).toContain('`alt` is required')
  })

  test('a frame node that another node already uses is an error', () => {
    const errors = checkDoc(
      doc([steps([frame('a'), frame('b')]), { type: 'prose', id: 'flow.a', text: 'x' }]),
    )
    expect(errors.join('\n')).toContain('id "flow.a" is already used')
  })

  test('a question about a frame or a region of a frame passes', () => {
    const d = doc([steps([frame('a', { regions: [region('r')] }), frame('b')])], {
      questions: [
        { id: 'q1', kind: 'text', prompt: 'Why?', about: 'flow.a' },
        { id: 'q2', kind: 'text', prompt: 'And?', about: 'flow.a.r' },
      ],
    })
    expect(checkDoc(d)).toEqual([])
    const p = compose(d)
    expect(p.questions.map((q) => [q.q.id, q.place, q.section])).toEqual([
      ['q1', 'section', 'flow'],
      ['q2', 'section', 'flow'],
    ])
  })

  test('the two-level ids resolve as items', () => {
    const d = doc([steps([frame('a', { regions: [region('r')] }), frame('b')])])
    expect(indexItems(d).byId.has('flow.a.r')).toBe(true)
    expect(indexItems(d).byId.has('flow.b')).toBe(true)
  })
})

describe('steps: page', () => {
  const d = doc([
    steps(
      [
        frame('a', { caption: 'First', detail: 'Look **here**.', regions: [region('r')] }),
        frame('b', { src: 'x/b.webm', caption: 'Second' }),
        frame('c'),
      ],
      { caption: 'The whole flow' },
    ),
  ])
  const page = compose(d)

  test('every frame is drawn, numbered and a node of its own', () => {
    expect(page.left).toContain('<ol class="steps-list">')
    expect(page.left.match(/class="steps-frame"/g)).toHaveLength(3)
    expect(page.left).toContain('data-node="flow.a"')
    expect(page.left).toContain('data-node="flow.b"')
    expect(page.left).toContain('data-node="flow.c"')
    expect(page.left).toContain('<figcaption>First</figcaption>')
    expect(page.left).toContain('<p class="steps-cap">The whole flow</p>')
  })

  test('an image is a .fig, so it opens in the lightbox; a video is a plain video', () => {
    expect(page.left).toContain('<figure class="fig" data-node="flow.a">')
    expect(page.left).toContain('<video src="x/b.webm" controls muted')
    expect(page.left).not.toContain('data-node="flow.b"><img')
  })

  test('a region is a node over its frame', () => {
    expect(page.left).toContain('<span class="fig-stage"><img')
    expect(page.left).toContain('data-node="flow.a.r"')
  })

  test('the script that adds Prev, Next and the counter is on the page', () => {
    // The page markup carries no script; the buttons and keys come from the client.
    expect(JSON.stringify(page.left)).not.toContain('steps-prev')
    return import('../src/lib/page/client.ts').then(({ CLIENT }) => {
      expect(CLIENT).toContain('steps-prev')
      expect(CLIENT).toContain('ArrowRight')
      expect(CLIENT).toMatch(/["'] of ["']/)
    })
  })

  test('titles and sections: frames and regions sit within the block', () => {
    expect(page.titles!['flow.a']).toBe('First')
    expect(page.titles!['flow.c']).toBe('Alt c')
    expect(page.titles!['flow.a.r']).toBe('Title r')
    expect(page.nav.map((s) => s.id)).toEqual(['flow'])
    const html = page.nav[0]!.html
    expect(html).toContain('<strong>here</strong>')
    expect(html).toContain('data-node="flow.a.r"')
    expect(html).toContain('1. First')
    expect(html).toContain('3. Alt c')
  })

  test('the block ships its own styles, and only on a page that has one', () => {
    expect(page.css).toContain('.steps.js')
    expect(compose(doc([{ type: 'prose', id: 'p', text: 'x' }])).css ?? '').not.toContain('.steps')
  })
})

describe('steps: markdown', () => {
  test('a numbered list of frames with captions, details and regions', () => {
    const md = renderMarkdown(
      doc([
        steps(
          [
            frame('a', { caption: 'First', detail: 'Look here.', regions: [region('r')] }),
            frame('b', { src: 'x/b.webm' }),
          ],
          { caption: 'The flow' },
        ),
      ]),
    )
    expect(md).toContain('1. ![Alt a](x/a.png)\n   First')
    expect(md).toContain('2. [Alt b](x/b.webm)')
    expect(md).toContain('Look here.')
    expect(md).toContain('1. **Title r** <!-- parley:item flow.a.r -->')
    expect(md).toContain('The flow')
  })
})

describe('steps: answers', () => {
  // A question's hash covers what the reviewer reads in the question, not the node it is about, so
  // an edit to a frame's src leaves an answer about that frame current, as it does for a figure.
  test('a frame edit does not make an answer about it out of date', () => {
    const q = { id: 'q', kind: 'text', prompt: 'Is this clear?', about: 'flow.a' } as const
    const hash = questionHash(q as never)
    expect(questionHash({ ...q, about: 'flow.b' } as never)).toBe(hash)
    const edited = steps([frame('a', { src: 'x/other.png' }), frame('b')])
    expect(checkDoc(doc([edited], { questions: [q] }))).toEqual([])
    expect(questionHash({ ...q, prompt: 'Is it?' } as never)).not.toBe(hash)
  })
})
