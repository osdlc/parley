/** The question meter's markup: a named group of links, described by a legend a button opens. */
import { expect, test } from 'vitest'

import { QBAR_LEGEND, renderQuestionBar } from '../src/lib/page/questions.ts'

const qs = [
  { id: 'a', prompt: 'Use `enum`?', kind: 'single' as const, options: [] },
  { id: 'b', prompt: 'Batch size?', kind: 'text' as const },
]

test('no questions, no meter', () => {
  expect(renderQuestionBar([])).toBe('')
})

test('the meter is a named group with one link per question', () => {
  const html = renderQuestionBar(qs)
  expect(html).toContain('role="group" aria-label="Questions to answer"')
  expect(html.match(/<a class="qseg"/g)).toHaveLength(2)
  expect(html).toContain('href="#q-a" data-nav-question="a"')
  // The number and the prompt are text for a screen reader before the script names the segment.
  expect(html).toContain('<span class="qseg-n">2</span><span class="qseg-t">Batch size?</span>')
})

test('the legend describes the group, a button opens it, and the tally repeats it', () => {
  const html = renderQuestionBar(qs)
  expect(html).toContain('aria-describedby="qbar-legend"')
  expect(html).toContain('id="qbar-help" aria-expanded="false" aria-controls="qbar-legend"')
  expect(html).toMatch(/<div class="qbar-legend" id="qbar-legend" hidden>/)
  expect(html).toContain(`id="qbar-tally" title="${QBAR_LEGEND}"`)
  // Every state in the words the segment names use.
  for (const words of [
    'needs your answer',
    'asked back',
    'answer out of date',
    'answered (closed by the agent)',
    'changed since you last looked',
  ]) {
    expect(QBAR_LEGEND).toContain(words)
    expect(html.slice(html.indexOf('qbar-legend" hidden'))).toContain(words)
  }
})
