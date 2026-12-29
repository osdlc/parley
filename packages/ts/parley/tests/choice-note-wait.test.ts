/**
 * A note beside a chosen option is a thread: `--wait` reports it until the agent has replied after
 * the note's last send, reports an edit made after that reply once, and `--mark-read` covers it.
 */
import { describe, expect, test } from 'vitest'

import { digest, pendingSends } from '../src/lib/answers.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import type { Answers, Choice, Question } from '../src/lib/doc.ts'
import { questionState, recordAnswers, reopenHolds } from '../src/lib/lifecycle.ts'

const t = (m: number) => `2026-10-20T10:0${m}:00.000Z`
const q: Question = {
  id: 'q1',
  prompt: 'Keep it?',
  kind: 'single',
  options: [{ id: 'keep', title: 'Keep' }],
} as Question
const agent = (id: string, at: string) => ({ id, from: 'agent' as const, text: 'Answer ' + id, at })
const reviewer = (id: string, at: string, text = 'why?') => ({
  id,
  from: 'reviewer' as const,
  text,
  at,
  sent: at,
})
const withNote = (extra: Partial<Choice>, top: Partial<Answers> = {}): Answers => ({
  ...emptyAnswers('demo'),
  ...top,
  choices: { q1: { selected: ['keep'], note: 'why?', at: t(0), sent: t(0), ...extra } },
})
const ids = (a: Answers) => pendingSends(a, [q], 1).map((i) => i.id)

describe('a choice note and the agent reply', () => {
  test('a note the agent replied to after its last send is not reported', () => {
    expect(ids(withNote({ replies: [agent('a1', t(1))] }))).toEqual([])
  })

  test('a note re-sent as a reply, then answered, is not reported', () => {
    const replies = [agent('a1', t(1)), reviewer('r1', t(2)), agent('a2', t(3))]
    expect(ids(withNote({ sent: t(2), replies }))).toEqual([])
  })

  test('a note edited and sent after the agent reply is reported once, then answered', () => {
    const edited = withNote({ note: 'why not?', sent: t(2), replies: [agent('a1', t(1))] })
    const [i] = pendingSends(edited, [q], 1)
    expect(i).toMatchObject({ id: 'q1', kind: 'note', replied: false, sent: t(2) })
    expect(i!.text).toContain('why not?')
    const answered = withNote({
      note: 'why not?',
      sent: t(2),
      replies: [agent('a1', t(1)), agent('a2', t(3))],
    })
    expect(ids(answered)).toEqual([])
  })

  test('an edit sent with the same timestamp as the reply is still answered', () => {
    expect(ids(withNote({ sent: t(1), replies: [agent('a1', t(1))] }))).toEqual([])
  })
})

describe('--mark-read and choice notes', () => {
  test('a note sent again after the read mark is new; one sent before it is not', () => {
    const resent = withNote({
      at: t(0),
      sent: t(3),
      replies: [agent('a1', t(1)), reviewer('r1', t(3))],
    })
    expect(questionState(q, { ...resent, agentReadAt: t(2) }, 1).newSinceRead).toBe(true)
    expect(questionState(q, { ...resent, agentReadAt: t(4) }, 1).newSinceRead).toBe(false)
  })
})

describe('the agent seen mark, asks, comments and odd times', () => {
  test('an agent --ack does not hide a note sent again after it', () => {
    const acked = withNote({ sent: t(1), replies: [agent('a1', t(0))], agentAck: t(2) })
    expect(ids(acked)).toEqual([])
    expect(ids(withNote({ sent: t(3), replies: [agent('a1', t(1))], agentAck: t(2) }))).toEqual([
      'q1',
    ])
  })

  test('a note sent again keeps the unanswered reviewer replies in its messages', () => {
    const replies = [agent('a1', t(1)), reviewer('r1', t(2), 'and this?')]
    const [i] = pendingSends(withNote({ note: 'final', sent: t(4), replies }), [q], 1)
    expect(i!.messages).toEqual(['and this?', expect.stringContaining('final')])
  })

  test('an ask sent again after the agent reply is reported once', () => {
    const ask = (sent: string, replies = [agent('a1', t(1))]) =>
      withNote({ selected: [], ask: 'which?', sent, replies })
    expect(ids(ask(t(0)))).toEqual([])
    expect(pendingSends(ask(t(3)), [q], 1)[0]).toMatchObject({ kind: 'ask', replied: false })
  })

  test('a plain comment with reviewer and agent replies keeps its old rule', () => {
    const a = (replies: NonNullable<Answers['comments'][number]['replies']>): Answers => ({
      ...emptyAnswers('demo'),
      comments: [{ id: 'c1', node: 'p', text: 'Why?', at: t(0), sent: t(0), replies }],
    })
    const rev = reviewer('r1', t(2))
    expect(pendingSends(a([agent('a1', t(1)), rev]), [], 1).map((i) => i.id)).toEqual(['c1'])
    expect(pendingSends(a([agent('a1', t(1)), rev, agent('a2', t(3))]), [], 1)).toEqual([])
  })

  test('times in other offsets order by the moment, and odd times never order', () => {
    // 10:02 at +02:00 is 08:02Z, before the agent reply at 10:01Z.
    const early = withNote({ sent: '2026-10-20T10:02:00.000+02:00', replies: [agent('a1', t(1))] })
    expect(ids(early)).toEqual([])
    const odd = withNote({ sent: 'later', replies: [agent('a1', t(1))] })
    expect(ids(odd)).toEqual([])
  })

  test('the digest drops (replied) once the note is edited and sent after the reply', () => {
    const line = (a: Answers) => digest('demo', a, [q], 1)
    expect(line(withNote({ sent: t(0), replies: [agent('a1', t(1))] }))).toContain('(replied)')
    expect(line(withNote({ sent: t(3), replies: [agent('a1', t(1))] }))).not.toContain('(replied)')
  })
})

describe('a re-send the page makes', () => {
  // What sendChoice saves: the note is sent again and the same text goes in as a reviewer reply.
  const pageResend = (): Answers => {
    const prev = withNote({ sent: t(0), replies: [agent('a1', t(1))] })
    const ch = prev.choices.q1!
    const next: Answers = {
      ...prev,
      choices: {
        q1: {
          ...ch,
          note: 'why not?',
          at: t(2),
          sent: t(2),
          replies: [
            ...ch.replies!,
            { id: 'r9', from: 'reviewer', text: 'why not?', at: t(2), sent: t(2) },
          ],
        },
      },
    }
    return recordAnswers(prev, next, [q], 1, new Date(t(4)))
  }

  test('lists the note once, as waiting', () => {
    const saved = pageResend()
    const [i] = pendingSends(saved, [q], 1)
    expect(i).toMatchObject({ id: 'q1', replied: false })
    expect(i!.messages).toBeUndefined()
    const text = digest('demo', saved, [q], 1)
    expect(text.match(/why not\?/g)!.length).toBe(2) // the question line and the one pending item
  })

  test('a later reviewer message is listed after the note, not before it', () => {
    const base = withNote({
      note: 'second',
      sent: t(3),
      replies: [agent('a1', t(1)), reviewer('r1', t(5), 'third')],
    })
    const [i] = pendingSends(base, [q], 1)
    expect(i!.messages).toEqual([expect.stringContaining('second'), 'third'])
    const early = withNote({
      note: 'second',
      sent: t(3),
      replies: [agent('a1', t(1)), reviewer('r1', t(2), 'first')],
    })
    expect(pendingSends(early, [q], 1)[0]!.messages).toEqual([
      'first',
      expect.stringContaining('second'),
    ])
  })
})

describe('a pick after an ask the agent replied to', () => {
  // What readChoice saves: the pick, no note, and the ask moved into the thread before the reply.
  const MOVED = `ask-q1-${t(0)}`
  const prev: Answers = {
    ...emptyAnswers('demo'),
    choices: {
      q1: { selected: [], ask: 'which?', at: t(0), sent: t(0), replies: [agent('a1', t(1))] },
    },
  }
  const picked = (): Answers =>
    recordAnswers(
      prev,
      {
        ...prev,
        choices: {
          q1: {
            selected: ['keep'],
            at: t(2),
            replies: [reviewer(MOVED, t(0), 'which?'), agent('a1', t(1))],
          },
        },
      },
      [q],
      1,
      new Date(t(4)),
    )

  test('keeps the ask first in the thread, with its send time', () => {
    expect(picked().choices.q1!.replies).toEqual([
      reviewer(MOVED, t(0), 'which?'),
      agent('a1', t(1)),
    ])
  })

  test('is an answer, with nothing waiting and nothing unsent', () => {
    const saved = picked()
    expect(questionState(q, saved, 1).status).toBe('answered')
    expect(pendingSends(saved, [q], 1)).toEqual([])
    expect(digest('demo', saved, [q], 1)).not.toContain('not sent')
  })

  test('a save sent again adds nothing', () => {
    const saved = picked()
    expect(recordAnswers(saved, saved, [q], 1, new Date(t(5))).choices.q1!.replies).toHaveLength(2)
  })

  test('a second tab that moves the ask too adds no second copy', () => {
    const saved = picked()
    const other: Answers = {
      ...saved,
      choices: {
        q1: {
          selected: ['keep'],
          at: t(3),
          replies: [reviewer(MOVED, t(0), 'which?'), agent('a1', t(1))],
        },
      },
    }
    expect(recordAnswers(saved, other, [q], 1, new Date(t(5))).choices.q1!.replies).toHaveLength(2)
  })

  test('an ask sent again as a reply is not moved a second time', () => {
    // The reviewer changed the ask and sent it again: the reply and the ask share a send time.
    const resent: Answers = {
      ...emptyAnswers('demo'),
      choices: {
        q1: {
          selected: [],
          ask: 'which one?',
          at: t(2),
          sent: t(2),
          replies: [agent('a1', t(1)), reviewer('r1', t(2), 'which one?'), agent('a2', t(3))],
        },
      },
    }
    const next = {
      ...resent,
      choices: {
        q1: {
          selected: ['keep'],
          at: t(4),
          replies: [reviewer(`ask-q1-${t(2)}`, t(2), 'which one?'), ...resent.choices.q1!.replies!],
        },
      },
    }
    const saved = recordAnswers(resent, next, [q], 1, new Date(t(5)))
    expect(saved.choices.q1!.replies!.filter((m) => m.text === 'which one?')).toHaveLength(1)
  })

  test('a reply with the same words, sent after the ask, is a new message, not the moved ask', () => {
    const nudged = recordAnswers(
      prev,
      {
        ...prev,
        choices: {
          q1: {
            selected: ['keep'],
            at: t(3),
            replies: [agent('a1', t(1)), reviewer('r2', t(2), 'which?')],
          },
        },
      },
      [q],
      1,
      new Date(t(4)),
    )
    expect(nudged.choices.q1!.replies!.map((m) => m.id)).toEqual(['a1', 'r2'])
  })
})

describe('reopenHolds compares times as dates', () => {
  const reopened = (replyAt: string, reopenAt: string) =>
    ({
      selected: [],
      at: reopenAt,
      reopened: { at: reopenAt, revision: 1 },
      replies: [agent('a1', replyAt)],
    }) as Choice

  test('an agent reply after the reopen settles it, whatever the offset', () => {
    // 10:30 at +02:00 is 08:30Z, before the reopen at 09:00Z: the reply is older, so it still holds.
    expect(
      reopenHolds(reopened('2026-10-20T10:30:00.000+02:00', '2026-10-20T09:00:00.000Z'), 2),
    ).toBe(true)
    // 12:30 at +02:00 is 10:30Z, after the reopen: the reply settles it at a later revision.
    expect(
      reopenHolds(reopened('2026-10-20T12:30:00.000+02:00', '2026-10-20T09:00:00.000Z'), 2),
    ).toBe(false)
  })
})
