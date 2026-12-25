/** Boxes a reviewer draws on an image: how they are checked, read back by the agent, and exported. */
import { describe, expect, test } from 'vitest'

import { digest, itemLine, sentItems } from '../src/lib/answers.ts'
import { answersProblem } from '../src/lib/answers-shape.ts'
import type { Answers, Comment } from '../src/lib/doc.ts'
import { renderMarkdown } from '../src/lib/markdown.ts'
import { fragmentBox } from '../src/lib/regions.ts'

const T = '2026-10-23T10:00:00.000Z'
const region = (value: string, over: Partial<Comment> = {}, src?: string): Comment => ({
  id: 'c0123456789abcdef01234567',
  node: 'mockup',
  text: 'Too tight',
  at: T,
  sent: T,
  selector: { type: 'FragmentSelector', value, ...(src ? { src } : {}) },
  ...over,
})
const answers = (...comments: Comment[]): Answers =>
  ({ doc: 'demo', updated: T, verdict: 'reviewing', comments, choices: {} }) as Answers

describe('fragmentBox', () => {
  test('reads percent as fractions, with the page when there is one', () => {
    expect(fragmentBox('xywh=percent:10,20.5,30,40')).toEqual({ x: 0.1, y: 0.205, w: 0.3, h: 0.4 })
    expect(fragmentBox('page=2&xywh=percent:0,0,100,100')).toEqual({
      x: 0,
      y: 0,
      w: 1,
      h: 1,
      page: 2,
    })
  })
  test('allows the page’s rounding past the edge, and nothing more', () => {
    expect(fragmentBox('xywh=percent:66.67,0,33.34,10')).toBeDefined()
    expect(fragmentBox('xywh=percent:70,0,40,10')).toBeUndefined()
  })
  test('refuses an empty box, pixels and other forms', () => {
    for (const v of ['xywh=percent:1,1,0,5', 'xywh=10,10,5,5', 'xywh=percent:a,1,1,1', '', 3])
      expect(fragmentBox(v)).toBeUndefined()
  })
})

describe('the answers file check', () => {
  test('a box inside the image passes, with or without a src', () => {
    expect(answersProblem(answers(region('xywh=percent:10,20,30,40')))).toBeUndefined()
    expect(
      answersProblem(answers(region('xywh=percent:10,20,30,40', {}, 'x/shot.png'))),
    ).toBeUndefined()
  })
  test('a box outside the image, or a src that is not a string, is refused', () => {
    expect(answersProblem(answers(region('xywh=percent:80,20,30,40')))).toContain(
      'with the box inside the image',
    )
    const bad = region('xywh=percent:10,20,30,40')
    ;(bad.selector as { src?: unknown }).src = 3
    expect(answersProblem(answers(bad))).toContain('"src" must be a string')
  })
})

describe('parley answers', () => {
  test('a sent box reads as a fraction box on its image, with its crop', () => {
    const c = region('xywh=percent:10,20,30,40', {
      crop: 'x/crops/demo/c0123456789abcdef01234567.png',
    })
    const [item] = sentItems(answers(c), [], 1)
    expect(item!.region).toEqual({ x: 0.1, y: 0.2, w: 0.3, h: 0.4, image: 'mockup' })
    expect(item!.quote).toBeUndefined()
    const line = itemLine(item!)
    expect(line).toContain('  region x 0.1 y 0.2 w 0.3 h 0.4 on image mockup\n')
    expect(line).toContain(`crop ${c.crop}`)
  })
  test('a box on an image inside an item names the image by its src', () => {
    const [item] = sentItems(
      answers(region('xywh=percent:0,0,50,50', {}, 'my shots/a b.png')),
      [],
      1,
    )
    expect(item!.region?.image).toBe('my shots/a b.png')
    expect(itemLine(item!)).toContain('  region x 0 y 0 w 0.5 h 0.5 on image my shots/a b.png\n')
    const md = renderMarkdown(
      {
        id: 'demo',
        title: 'Demo',
        created: '2026-10-23',
        blocks: [{ type: 'prose', id: 'mockup', text: 'Text.' }],
      } as never,
      { answers: answers(region('xywh=percent:0,0,50,50', {}, 'my shots/a b.png')) },
    )
    expect(md).toContain('- Reviewer region x 0 y 0 w 0.5 h 0.5 on image my shots/a b.png\n')
  })
  test('a box on a PDF page in the viewer names the file and the page', () => {
    const c = region('page=3&xywh=percent:0,0,50,50', { node: 'f:docs/a.pdf' })
    expect(digest('demo', answers(c), [], 1)).toContain(
      'region page 3 x 0 y 0 w 0.5 h 0.5 on image docs/a.pdf',
    )
  })
  test('a stored value the page could not have written is shown as it is', () => {
    const [item] = sentItems(answers(region('xywh=1,2,3,4')), [], 1)
    expect(item!.region).toBeUndefined()
    expect(item!.quote).toBe('region xywh=1,2,3,4')
  })
})

describe('the markdown export', () => {
  const doc = {
    id: 'demo',
    title: 'Demo',
    created: '2026-10-23',
    blocks: [
      { type: 'figure', id: 'mockup', src: 'x/m.png', alt: 'Mockup' },
      { type: 'prose', id: 'p', text: 'After.' },
    ],
  }
  test('lists each sent box under its block, and leaves out drafts', () => {
    const { sent: _, ...draft } = region('xywh=percent:1,1,2,2', { id: 'c1', text: 'Draft' })
    const md = renderMarkdown(doc as never, {
      answers: answers(region('xywh=percent:10,20,30,40'), draft),
    })
    const at = md.indexOf('- Reviewer region x 0.1 y 0.2 w 0.3 h 0.4 on image mockup\n')
    expect(at).toBeGreaterThan(md.indexOf('![Mockup]'))
    expect(at).toBeLessThan(md.indexOf('After.'))
    // The comment's words stay out, as every other reviewer comment's do.
    expect(md).not.toContain('Too tight')
    expect(md).not.toContain('x 0.01')
  })
  test('without answers the export is unchanged', () => {
    expect(renderMarkdown(doc as never)).not.toContain('Reviewer region')
  })
})
