/**
 * The `finding` block: the shape, the `check` rules, the node ids (`<block>`, `<block>.<evidence>`,
 * `<block>.<evidence>.<frame>` and one level further for a region), the page the server draws with
 * the summary and filter chips, and the markdown export.
 */
import { describe, expect, test } from 'vitest'

import { checkDoc, compose, type ParleyDoc } from '../src/lib/compose.ts'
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
const shot = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  src: `x/${id}.png`,
  alt: `Alt ${id}`,
  ...over,
})
const finding = (id: string, over: Record<string, unknown> = {}) => ({
  type: 'finding',
  id,
  ref: id.toUpperCase(),
  summary: `Summary ${id}`,
  severity: 'should',
  ...over,
})
const doc = (blocks: unknown[], over: Record<string, unknown> = {}): ParleyDoc =>
  ({ id: 'd', title: 'D', created: '2026-11-21', blocks, ...over }) as ParleyDoc

describe('finding: check', () => {
  test('a well-formed finding passes, with every kind of evidence', () => {
    const d = doc([
      finding('ux-1', {
        status: 'fixed',
        area: 'Checkout',
        problem: 'Bad.',
        fix: 'Good.',
        refs: ['src/a.ts', 'src/b.vue:12'],
        evidence: [
          shot('one', { regions: [region('r')], caption: 'One' }),
          shot('two', { src: 'x/two.webm' }),
          { id: 'seq', frames: [frame('a', { regions: [region('r')] }), frame('b')] },
        ],
      }),
    ])
    expect(checkDoc(d)).toEqual([])
  })

  test('ref, summary and severity are required', () => {
    const errors = checkDoc(doc([{ type: 'finding', id: 'f' }])).join('\n')
    for (const k of ['ref', 'summary', 'severity']) expect(errors).toContain(`\`${k}\` is required`)
  })

  test('severity and status are enums', () => {
    const errors = checkDoc(doc([finding('f', { severity: 'major', status: 'done' })])).join('\n')
    expect(errors).toContain('`severity` must be blocker, should or nice')
    expect(errors).toContain('`status` must be open, fixed or wontfix')
  })

  test('a repeated ref is an error on the later finding only', () => {
    const errors = checkDoc(doc([finding('a', { ref: 'UX-1' }), finding('b', { ref: 'UX-1' })]))
    expect(errors).toHaveLength(1)
    expect(errors[0]).toContain('blocks[1] (finding b)')
    expect(errors[0]).toContain('`ref` "UX-1" is already used')
  })

  test.each(['/etc/passwd', '../a.ts', 'https://e.com/a.ts', 'src/a.ts:0', 'src/a.ts:x'])(
    'rejects the ref path %s',
    (r) => {
      expect(checkDoc(doc([finding('f', { refs: [r] })])).join('\n')).toContain('refs[0]')
    },
  )

  test('evidence needs src or frames, one of the two', () => {
    const both = checkDoc(doc([finding('f', { evidence: [shot('a', { frames: [] })] })]))
    const none = checkDoc(doc([finding('f', { evidence: [{ id: 'a' }] })]))
    for (const errors of [both, none]) expect(errors.join('\n')).toContain('`src` (an image')
  })

  test('evidence follows the figure rules', () => {
    const e = (over: Record<string, unknown>) =>
      checkDoc(doc([finding('f', { evidence: [shot('a', over)] })])).join('\n')
    expect(e({ src: '../a.png' })).toContain('`src` must be x/<file>')
    expect(e({ alt: undefined })).toContain('`alt` is required')
    expect(e({ src: 'x/a.mp4', regions: [region('r')] })).toContain('cannot mark a video')
    expect(e({ regions: [region('r'), region('r')] })).toContain('region id "r" is listed twice')
  })

  test('frames follow the steps rules, naming the evidence', () => {
    const errors = checkDoc(
      doc([finding('f', { evidence: [{ id: 'seq', frames: [frame('a'), frame('a')] }] })]),
    ).join('\n')
    expect(errors).toContain('evidence[0] (id seq).frames[1] (id a)')
    expect(errors).toContain('frame id "a" is listed twice')
    expect(
      checkDoc(doc([finding('f', { evidence: [{ id: 'seq', frames: [frame('a')] }] })])).join('\n'),
    ).toContain('needs at least 2 frames')
  })

  test('regions belong on a frame, not on evidence that holds frames', () => {
    const errors = checkDoc(
      doc([
        finding('f', {
          evidence: [{ id: 'seq', frames: [frame('a'), frame('b')], regions: [region('r')] }],
        }),
      ]),
    )
    expect(errors.join('\n')).toContain('go on a frame')
  })

  test('evidence ids are dot-free and unique', () => {
    const dot = checkDoc(doc([finding('f', { evidence: [shot('a.b')] })])).join('\n')
    expect(dot).toContain('lower case letters, digits and dashes')
    const twice = checkDoc(doc([finding('f', { evidence: [shot('a'), shot('a')] })])).join('\n')
    expect(twice).toContain('evidence id "a" is listed twice')
  })

  test('a node that another node already uses is an error', () => {
    const d = doc([
      finding('f', { evidence: [shot('a')] }),
      { type: 'prose', id: 'f.a', text: 'x' },
    ])
    expect(checkDoc(d).join('\n')).toContain('id "f.a" is already used')
  })
})

describe('finding: node ids', () => {
  const d = doc([
    finding('f', {
      evidence: [
        shot('one', { regions: [region('r')] }),
        { id: 'seq', frames: [frame('a', { regions: [region('r')] }), frame('b')] },
      ],
    }),
  ])

  test('block, evidence, frame and region are items', () => {
    const ids = indexItems(d).byId
    for (const id of ['f', 'f.one', 'f.one.r', 'f.seq', 'f.seq.a', 'f.seq.a.r', 'f.seq.b'])
      expect(ids.has(id), id).toBe(true)
  })

  test('a question about an evidence frame or region passes and sits in the finding', () => {
    const withQ = doc(d.blocks, {
      questions: [
        { id: 'q1', kind: 'text', prompt: 'Why?', about: 'f.seq.a' },
        { id: 'q2', kind: 'text', prompt: 'And?', about: 'f.one.r' },
      ],
    })
    expect(checkDoc(withQ)).toEqual([])
    expect(compose(withQ).questions.map((q) => [q.q.id, q.section])).toEqual([
      ['q1', 'f'],
      ['q2', 'f'],
    ])
  })
})

describe('finding: page', () => {
  const d = doc([
    finding('f', {
      severity: 'blocker',
      area: 'Checkout',
      problem: 'The button is **hidden**.',
      fix: 'Pin it.',
      refs: ['src/a.ts:12', 'docs/b.md'],
      evidence: [
        shot('one', { regions: [region('r')], caption: 'The form' }),
        shot('vid', { src: 'x/v.webm' }),
        { id: 'seq', caption: 'The flow', frames: [frame('a'), frame('b')] },
      ],
    }),
  ])
  const page = compose(d)

  test('the finding is a node with its chips, ref and summary', () => {
    expect(page.left).toContain('<div class="finding" data-node="f" data-sev="blocker"')
    expect(page.left).toContain('data-status="open"')
    expect(page.left).toContain('data-area="Checkout"')
    expect(page.left).toContain('<span class="chip tone-bad">blocker</span>')
    expect(page.left).toContain('<b class="find-ref">F</b>')
    expect(page.left).toContain('<strong>hidden</strong>')
  })

  test('refs are links to the served file, with the line', () => {
    expect(page.left).toContain('href="/f/src/a.ts#L12"')
    expect(page.left).toContain('href="/f/docs/b.md"')
  })

  test('evidence is drawn with the shared media markup and the steps markup', () => {
    expect(page.left).toContain('<figure class="fig" data-node="f.one">')
    expect(page.left).toContain('data-node="f.one.r"')
    expect(page.left).toContain('<video src="x/v.webm" controls muted')
    expect(page.left).toContain('<div class="steps" data-node="f.seq"><ol class="steps-list">')
    expect(page.left.match(/class="steps-frame"/g)).toHaveLength(2)
    expect(page.left).toContain('data-node="f.seq.a"')
    expect(page.left).toContain('<p class="steps-cap">The flow</p>')
  })

  test('titles and the reading section list every evidence node within the block', () => {
    expect(page.titles!['f.one']).toBe('The form')
    expect(page.titles!['f.one.r']).toBe('Title r')
    expect(page.titles!['f.seq.b']).toBe('Alt b')
    expect(page.nav.map((s) => [s.id, s.title])).toEqual([['f', 'F — Summary f']])
    expect(page.nav[0]!.html).toContain('data-node="f.seq.a"')
  })

  test('a finding with no evidence has no reading section text', () => {
    expect(compose(doc([finding('g')])).nav[0]!.html).toBe('')
  })

  test('the block ships its styles, and the steps styles only with evidence', () => {
    expect(page.css).toContain('.finding')
    expect(page.css).toContain('.steps.js')
    expect(compose(doc([finding('g')])).css).not.toContain('.steps.js')
    expect(compose(doc([{ type: 'prose', id: 'p', text: 'x' }])).css ?? '').not.toContain(
      '.finding',
    )
  })

  test('the steps script is the one page script; it serves findings by class', () => {
    return import('../src/lib/page/client.ts').then(({ CLIENT }) => {
      expect(CLIENT).toContain('find-chip')
      expect(CLIENT.match(/steps-prev/g)!.length).toBeGreaterThan(0)
    })
  })
})

describe('finding: summary and filters', () => {
  const many = doc([
    finding('a', { severity: 'blocker', area: 'Cart' }),
    finding('b', { severity: 'should', status: 'fixed', area: 'Cart' }),
    finding('c', { severity: 'should', status: 'wontfix', area: 'Pay' }),
    { type: 'prose', id: 'p', text: 'x' },
  ])
  const page = compose(many)

  test('one summary, before the first finding, with counts by severity and status', () => {
    expect(page.left.match(/class="finds-bar"/g)).toHaveLength(1)
    expect(page.left.indexOf('finds-bar')).toBeLessThan(page.left.indexOf('data-node="a"'))
    const bar = page.left.slice(page.left.indexOf('finds-sum'), page.left.indexOf('data-node="a"'))
    expect(bar).toContain('3 findings')
    for (const c of ['1 blocker', '2 should', '1 open', '1 fixed', '1 wontfix'])
      expect(bar).toContain(c)
    expect(bar).not.toContain('nice')
  })

  test('the chips are hidden until the script runs, one per value, grouped', () => {
    expect(page.left).toContain('<div class="finds-chips" hidden>')
    for (const [k, v] of [
      ['sev', 'blocker'],
      ['sev', 'should'],
      ['status', 'open'],
      ['status', 'fixed'],
      ['area', 'Cart'],
      ['area', 'Pay'],
    ])
      expect(page.left).toContain(`data-k="${k}" data-v="${v}" aria-pressed="false"`)
    expect(page.left).not.toContain('data-v="nice"')
  })

  test('each finding carries the values the chips match on', () => {
    expect(page.left).toContain('data-sev="should" data-status="fixed" data-area="Cart"')
  })

  test('a single finding gets no summary', () => {
    expect(compose(doc([finding('a')])).left).not.toContain('finds-bar')
  })

  test('a group with one value gets no chips', () => {
    const left = compose(
      doc([finding('a', { area: 'Cart', severity: 'nice' }), finding('b', { area: 'Cart' })]),
    ).left
    expect(left).not.toContain('data-k="area"')
    expect(left).not.toContain('data-k="status"')
    expect(left).toContain('data-k="sev"')
  })
})

describe('finding: markdown', () => {
  test('heading, a meta line, problem, fix, refs and evidence', () => {
    const md = renderMarkdown(
      doc([
        finding('f', {
          area: 'Cart',
          problem: 'Bad.',
          fix: 'Good.',
          refs: ['src/a.ts:12'],
          evidence: [
            shot('one', { regions: [region('r')], caption: 'The form' }),
            shot('vid', { src: 'x/v.webm' }),
            { id: 'seq', frames: [frame('a'), frame('b')] },
          ],
        }),
      ]),
    )
    expect(md).toContain('F — Summary f')
    expect(md).not.toContain('### finding')
    expect(md).toContain('**should** · open · Cart')
    expect(md).toContain('**Problem:**\n\nBad.')
    expect(md).toContain('**Fix:**\n\nGood.')
    expect(md).toContain('`src/a.ts:12`')
    expect(md).toContain('![Alt one](x/one.png) <!-- parley:item f.one -->')
    expect(md).toContain('The form')
    expect(md).toContain('1. **Title r** <!-- parley:item f.one.r -->')
    expect(md).toContain('[Alt vid](x/v.webm)')
    expect(md).toContain('1. ![Alt a](x/a.png)')
    expect(md).toContain('2. ![Alt b](x/b.png)')
  })

  test('a title on the block wins as the heading', () => {
    expect(renderMarkdown(doc([finding('f', { title: 'Own title' })]))).toContain('Own title')
  })
})
