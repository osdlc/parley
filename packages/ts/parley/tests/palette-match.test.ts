/** The command palette's matcher (src/lib/palette-match.ts). */
import { describe, expect, test } from 'vitest'

import { rank, score } from '../src/lib/palette-match.ts'

const E = (label: string, hint?: string) => (hint === undefined ? { label } : { label, hint })
const labels = (xs: { label: string }[]) => xs.map((x) => x.label)

describe('palette matcher', () => {
  test('an empty query keeps every entry, in order', () => {
    const xs = [E('b'), E('a'), E('c')]
    expect(rank(xs, '')).toEqual(xs)
    expect(rank(xs, '   ')).toEqual(xs)
  })

  test('every word must match; case does not matter', () => {
    const xs = [E('Show the Threads tab'), E('Show the Questions tab'), E('Settings')]
    expect(labels(rank(xs, 'THREADS tab'))).toEqual(['Show the Threads tab'])
    expect(labels(rank(xs, 'tab show'))).toEqual(['Show the Threads tab', 'Show the Questions tab'])
    expect(rank(xs, 'threads nope')).toEqual([])
  })

  test('a match at the start of a word ranks above one inside a word, and earlier above later', () => {
    const xs = [E('Restart'), E('Start review'), E('A start')]
    expect(labels(rank(xs, 'start'))).toEqual(['Start review', 'A start', 'Restart'])
  })

  test('the label ranks above the hint', () => {
    const xs = [E('Next item', 'command j'), E('Open the questions', 'command item')]
    expect(labels(rank(xs, 'item'))).toEqual(['Next item', 'Open the questions'])
  })

  test('letters in order find an entry when no word matches as a substring', () => {
    const xs = [E('Threads, Questions'), E('Settings')]
    expect(labels(rank(xs, 'tq'))).toEqual(['Threads, Questions'])
    expect(score('tq', E('Threads, Questions'))).toEqual({
      score: expect.any(Number),
      exact: false,
    })
  })

  test('letters in order are dropped when another entry matches every word as a substring', () => {
    const xs = [
      E('Anything else that reads orders that the agent should know about?'),
      E('Show the Threads tab'),
    ]
    expect(labels(rank(xs, 'threads tab'))).toEqual(['Show the Threads tab'])
  })

  test('letters in order are used only for a one-word query', () => {
    const q = E('Can a whole column move on the hot path while the backfill runs?')
    expect(labels(rank([q], 'cmt on the whole'))).toEqual([])
    expect(labels(rank([q], 'bkfl'))).toEqual([q.label])
  })

  test('a typo finds nothing', () => {
    expect(rank([E('Settings')], 'setitngs')).toEqual([])
  })

  test('equal scores keep the given order', () => {
    const xs = [E('Item one'), E('Item two'), E('Item three')]
    expect(labels(rank(xs, 'item'))).toEqual(['Item one', 'Item two', 'Item three'])
  })
})
