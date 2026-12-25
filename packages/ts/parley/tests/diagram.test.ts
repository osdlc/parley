/** A flowchart's labels: two lines before any word is cut, in a shape as tall as its words. */
import { expect, test } from 'vitest'

import { type FlowNode, flowchartSvg, sequenceSvg } from '../src/lib/diagram.ts'

const node = (id: string, n: number, label: string, more: Partial<FlowNode> = {}): FlowNode => ({
  id,
  n,
  label,
  shape: 'rect',
  ...more,
})
const labels = (svg: string) =>
  [...svg.matchAll(/class="node-label"[^>]*>([^<]*)</g)].map((m) => m[1])
const heights = (svg: string) =>
  [...svg.matchAll(/ height="(\d+)" rx="6" class="shape"/g)].map((m) => Number(m[1]))

test('a label too long for one line takes two, whole, and its shape grows', () => {
  const svg = flowchartSvg(
    [
      node('a', 1, 'Short'),
      node('b', 2, 'Skip any orders the warehouse has already shipped'),
      node('c', 3, 'Short again'),
    ],
    [
      { from: 'a', to: 'b' },
      { from: 'b', to: 'c' },
    ],
  )
  expect(labels(svg)).toEqual([
    '1. Short',
    '2. Skip any orders the warehouse',
    'has already shipped',
    '3. Short again',
  ])
  expect(heights(svg)).toEqual([46, 60, 46])
  // Nothing is cut, so nothing needs a tip; and no browser tooltip, which can stay up.
  expect(svg).not.toContain('data-tip')
  expect(svg).not.toContain('<title>')
  // The arrows still run from one shape's foot to the next one's head: 32 apart, less the arrowhead.
  const gaps = [...svg.matchAll(/y1="([\d.]+)" x2="\d+" y2="([\d.]+)" class="edge"/g)]
  expect(gaps.map((m) => Number(m[2]) - Number(m[1]))).toEqual([26, 26])
})

test('a label too long for two lines is cut, and its whole text is the tip of its shape', () => {
  const long =
    'Write the new status for every order in the batch, then tell the report job to start'
  const svg = flowchartSvg([node('a', 1, long, { sub: 'worker', shape: 'diamond' })], [])
  expect(labels(svg)).toHaveLength(2)
  expect(labels(svg)[1]).toMatch(/…$/)
  expect(svg).toContain(`data-node="a" data-tip="1. ${long} · worker"`)
})

test('a word longer than a line is broken, and a sequence’s cut words are a tip', () => {
  const word = 'x'.repeat(50)
  expect(labels(flowchartSvg([node('a', 1, word)], []))).toEqual([
    '1.' + ' ' + 'x'.repeat(31),
    'x'.repeat(19),
  ])
  const svg = sequenceSvg(
    [
      { id: 'p', label: 'p' },
      { id: 'q', label: 'q' },
    ],
    [
      {
        id: 'm',
        n: 1,
        from: 'p',
        to: 'q',
        kind: 'call',
        label: 'Ask for every order of the last year',
      },
    ],
  )
  expect(svg).toContain('data-node="m" data-tip="1. Ask for every order of the last year"')
  expect(svg).not.toContain('<title>')
})
