/**
 * `isAnswered` and `isClosed`: what settles a question, shared by the index page's count and the
 * page itself; and what a reviewer's reopen does to the answers file.
 */
import { describe, expect, test } from 'vitest'

import type { Answers, Choice, Question } from '../src/lib/doc.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import {
  isAnswered,
  isClosed,
  questionHash,
  questionState,
  recordAnswers,
  reopenHolds,
} from '../src/lib/lifecycle.ts'

const single: Question = {
  id: 'q',
  kind: 'single',
  prompt: 'Pick',
  options: [{ id: 'a', title: 'A' }],
}
const text: Question = { id: 't', kind: 'text', prompt: 'Say' }
const choice = (over: Partial<Choice>): Choice => ({ selected: [], at: 't', ...over }) as Choice

describe('isAnswered', () => {
  test('a pick answers a choice question, with or without a note', () => {
    expect(isAnswered(single, choice({ selected: ['a'] }), 1)).toBe(true)
    expect(isAnswered(single, choice({ selected: ['a'], note: 'because' }), 1)).toBe(true)
  })
  test('a note with no pick leaves a choice question open', () => {
    expect(isAnswered(single, choice({ note: 'not sure' }), 1)).toBe(false)
  })
  test('words answer a text question; blank words do not', () => {
    expect(isAnswered(text, choice({ note: 'here' }), 1)).toBe(true)
    expect(isAnswered(text, choice({ note: '  ' }), 1)).toBe(false)
  })
  test('an ask is never an answer; a closed question always is', () => {
    expect(isAnswered(single, choice({ ask: 'what about B?' }), 1)).toBe(false)
    expect(isAnswered({ ...single, status: 'closed' }, undefined, 1)).toBe(true)
  })
})

describe('a reviewer reopening a question', () => {
  const closed: Question = { ...single, status: 'closed', resolution: 'A it is' }
  const AT = '2026-10-11T10:00:00Z'
  const reopened = (over: Partial<Choice> = {}) =>
    choice({ reopened: { at: AT, revision: 1, closed: true, resolution: 'A it is' }, ...over })
  const agentReply = {
    id: 'm6',
    from: 'agent' as const,
    text: 'Noted.',
    at: '2026-10-11T10:05:00Z',
  }

  test('a reopen overrides status closed on the revision it was made on', () => {
    expect(isClosed(closed, undefined, 1)).toBe(true)
    expect(isClosed(closed, reopened(), 1)).toBe(false)
    expect(isAnswered(closed, reopened(), 1)).toBe(false)
    expect(reopenHolds(reopened(), 1)).toBe(true)
    expect(
      questionState(closed, { ...emptyAnswers('d'), choices: { q: reopened() } }, 1),
    ).toMatchObject({ status: 'open', reopened: AT })
  })
  test('a new revision with no reply after the reopen leaves it holding', () => {
    expect(reopenHolds(reopened(), 2)).toBe(true)
    expect(isClosed(closed, reopened(), 2)).toBe(false)
  })
  test('a reply and a new revision settle it, closed again with the same resolution', () => {
    const answered = reopened({ replies: [agentReply] })
    expect(reopenHolds(answered, 2)).toBe(false)
    expect(isClosed(closed, answered, 2)).toBe(true)
    expect(
      questionState(closed, { ...emptyAnswers('d'), choices: { q: answered } }, 2),
    ).toMatchObject({ status: 'closed', reopened: undefined })
  })
  test('a revision between the reopen and the reply does not settle it; the next one does', () => {
    // Reopened on revision 1, the document went to 2, then the agent replied on 2.
    const answered = reopened({ replies: [{ ...agentReply, revision: 2 }] })
    expect(reopenHolds(answered, 2)).toBe(true)
    expect(isClosed(closed, answered, 2)).toBe(false)
    expect(reopenHolds(answered, 3)).toBe(false)
    expect(isClosed(closed, answered, 3)).toBe(true)
  })
  test('a reply from before the reopen does not count', () => {
    const old = { ...agentReply, at: '2026-10-11T09:00:00Z' }
    expect(reopenHolds(reopened({ replies: [old] }), 2)).toBe(true)
  })
  test('a closed reopen is not settled by a reply alone, nor by a reply and a new answer', () => {
    expect(reopenHolds(reopened({ replies: [agentReply] }), 1)).toBe(true)
    expect(
      reopenHolds(
        reopened({ replies: [agentReply], selected: ['a'], at: '2026-10-11T10:06:00Z' }),
        1,
      ),
    ).toBe(true)
  })
  test('an answered reopen is settled once the agent replied and the reviewer answered again', () => {
    const open = (over: Partial<Choice>) => choice({ reopened: { at: AT, revision: 1 }, ...over })
    expect(reopenHolds(open({ replies: [agentReply] }), 1)).toBe(true)
    expect(reopenHolds(open({ selected: ['a'], at: '2026-10-11T10:06:00Z' }), 1)).toBe(true)
    expect(
      reopenHolds(open({ replies: [agentReply], selected: ['a'], at: '2026-10-11T10:06:00Z' }), 1),
    ).toBe(false)
  })
  test('a reopen of an answered question does not override a later close', () => {
    expect(isClosed(closed, choice({ reopened: { at: AT, revision: 1 } }), 1)).toBe(true)
  })

  const prev: Answers = {
    ...emptyAnswers('d'),
    choices: { q: choice({ selected: ['a'], at: '2026-10-11T09:59:00Z', revision: 1 }) },
  }
  const reopen: Answers = {
    ...emptyAnswers('d'),
    choices: { q: choice({ at: AT, reopened: { at: AT, revision: 1 } }) },
  }
  const now = new Date('2026-10-11T10:00:30Z')
  const NOW = now.toISOString()

  test('the server keeps the cleared answer in history, even one given moments before', () => {
    const out = recordAnswers(prev, reopen, [single], 1, now)
    expect(out.choices.q!.selected).toEqual([])
    // Stamped when the server received it, not with the page's clock.
    expect(out.choices.q!.reopened).toEqual({
      at: NOW,
      revision: 1,
      cleared: '2026-10-11T09:59:00Z',
    })
    expect(out.choices.q!.history).toEqual([
      { selected: ['a'], note: undefined, ask: undefined, at: '2026-10-11T09:59:00Z', revision: 1 },
    ])
    // A later answer keeps the reopen mark and coalesces as usual.
    const answered = recordAnswers(
      out,
      {
        ...out,
        choices: { q: { ...out.choices.q!, selected: ['a'], at: '2026-10-11T10:01:00Z' } },
      },
      [single],
      1,
      new Date('2026-10-11T10:01:00Z'),
    )
    expect(answered.choices.q!.reopened?.cleared).toBe('2026-10-11T09:59:00Z')
    expect(answered.choices.q!.history).toHaveLength(1)
  })
  test('a save that lacks the reopen keeps it', () => {
    const out = recordAnswers(prev, reopen, [single], 1, now)
    const lacking = recordAnswers(
      out,
      { ...emptyAnswers('d'), choices: { q: choice({ at: AT }) } },
      [single],
      1,
      now,
    )
    expect(lacking.choices.q!.reopened?.at).toBe(NOW)
  })
  test('the server stamps the revision, so a reopen from a tab behind the document holds', () => {
    const out = recordAnswers(prev, reopen, [single], 2, now)
    expect(out.choices.q!.reopened).toMatchObject({ at: NOW, revision: 2 })
  })
  test('a save after the agent settles it drops the reopen', () => {
    const out = recordAnswers(prev, reopen, [single], 1, now)
    out.choices.q!.replies = [agentReply]
    const later = recordAnswers(out, out, [single], 2, now)
    expect(later.choices.q!.reopened).toBeUndefined()
  })
  test('a reopen the page carries over unchanged is not a new reopen', () => {
    const out = recordAnswers(prev, reopen, [single], 1, now)
    const again = recordAnswers(
      out,
      { ...out, choices: { q: { ...out.choices.q!, note: 'still open' } } },
      [single],
      1,
      new Date('2026-10-11T10:02:00Z'),
    )
    expect(again.choices.q!.reopened).toEqual(out.choices.q!.reopened)
  })
})

describe('replies the reviewer has seen', () => {
  const at = (s: string) => new Date(`2026-10-18T00:00:0${s}.000Z`)
  test('a new mark is stamped when the server takes it, and a stored one keeps its time', () => {
    const first = recordAnswers(
      emptyAnswers('d'),
      { ...emptyAnswers('d'), seenReplies: { r1: 'page clock' } },
      [],
      1,
      at('1'),
    )
    expect(first.seenReplies).toEqual({ r1: at('1').toISOString() })
    const second = recordAnswers(
      first,
      { ...first, seenReplies: { r1: 'page clock', r2: 'page clock' } },
      [],
      1,
      at('2'),
    )
    expect(second.seenReplies).toEqual({
      r1: at('1').toISOString(),
      r2: at('2').toISOString(),
    })
  })
  test('a save without a stored mark does not drop it', () => {
    const stored = { ...emptyAnswers('d'), seenReplies: { r1: at('1').toISOString() } }
    expect(recordAnswers(stored, emptyAnswers('d'), [], 1, at('2')).seenReplies).toEqual({
      r1: at('1').toISOString(),
    })
    expect(recordAnswers(emptyAnswers('d'), emptyAnswers('d'), [], 1).seenReplies).toBeUndefined()
  })
})

describe('questionHash', () => {
  const q: Question = { id: 'q', prompt: 'Pick', kind: 'text' }
  test('ignores priority, so re-ranking a question is not an edit', () => {
    expect(questionHash({ ...q, priority: 'high' })).toBe(questionHash(q))
    expect(questionHash({ ...q, priority: 'low' })).toBe(questionHash(q))
  })
  test('still changes with the prompt', () => {
    expect(questionHash({ ...q, prompt: 'Other' })).not.toBe(questionHash(q))
  })
})
