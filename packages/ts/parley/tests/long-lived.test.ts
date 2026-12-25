/**
 * Long-lived documents: an agent edits matrix cell states and plan task statuses over weeks. Such
 * an edit changes no question, so answers and seen markers stay as they were whether or not
 * `revision` is raised. A raised `revision` changes only what depends on it: a reopen the agent
 * replied to is settled, a new save is not folded into the previous one, and a reply is stamped
 * with it. The skill's "Revising" text (`writing.md`) states this rule.
 */
import { describe, expect, test } from 'vitest'

import type { ParleyDoc } from '../src/lib/compose.ts'
import { renderDoc } from '../src/lib/compose.ts'
import { allQuestions } from '../src/lib/answers.ts'
import type { Answers } from '../src/lib/doc.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import {
  isAnswered,
  isOutOfDate,
  questionHash,
  questionState,
  recordAnswers,
  reopenHolds,
} from '../src/lib/lifecycle.ts'

const OPTIONS = [
  { id: 'a', title: 'A' },
  { id: 'b', title: 'B' },
]

/** A tracker: a matrix, a plan, and questions about a column, a task and the whole. */
const tracker = (o: { revision?: number; cell?: 'valid' | 'warn'; task?: 'todo' | 'done' } = {}) =>
  ({
    id: 'tracker',
    title: 'Release tracker',
    created: '2026-10-01',
    ...(o.revision ? { revision: o.revision } : {}),
    blocks: [
      {
        type: 'matrix',
        id: 'status',
        rows: [
          { id: 'lib-a', title: 'Library A' },
          { id: 'lib-b', title: 'Library B' },
        ],
        columns: [
          { id: 'docs', title: 'Docs' },
          { id: 'tests', title: 'Tests' },
        ],
        cells: [
          { row: 'lib-a', column: 'docs', state: o.cell ?? 'warn', reason: 'Readme is thin' },
          { row: 'lib-a', column: 'tests', state: 'valid' },
          { row: 'lib-b', column: 'docs', state: 'valid' },
          { row: 'lib-b', column: 'tests', state: 'valid' },
        ],
      },
      {
        type: 'plan',
        id: 'steps',
        phases: [
          {
            id: 'ship',
            title: 'Ship',
            workstreams: [
              {
                id: 'ws',
                title: 'Release',
                tasks: [
                  { id: 'tag', title: 'Tag it', status: o.task ?? 'todo' },
                  { id: 'publish', title: 'Publish it', status: 'todo' },
                ],
              },
            ],
          },
        ],
      },
      {
        type: 'question',
        id: 'asks',
        questions: [
          { id: 'order', kind: 'single', prompt: 'Which first?', options: OPTIONS },
          {
            id: 'docs-q',
            kind: 'single',
            prompt: 'Is the readme ok?',
            options: OPTIONS,
            about: 'docs',
          },
          { id: 'tag-q', kind: 'single', prompt: 'Tag now?', options: OPTIONS, about: 'tag' },
        ],
      },
    ],
  }) as ParleyDoc

const T0 = '2026-10-20T10:00:00.000Z'
const T1 = '2026-10-20T10:05:00.000Z'
const NOW = new Date('2026-10-20T10:10:00.000Z')

/** The reviewer answered every question and looked at each; one is a closed-after-reopen candidate. */
const answered = (doc: ParleyDoc): Answers => {
  const qs = allQuestions(doc)
  const a = emptyAnswers('tracker')
  for (const q of qs) {
    a.choices[q.id] = {
      selected: ['a'],
      at: T0,
      hash: questionHash(q),
      revision: doc.revision ?? 1,
    }
  }
  a.seen = Object.fromEntries(qs.map((q) => [q.id, questionHash(q)]))
  return a
}

describe('a status-only edit', () => {
  const before = tracker()
  const after = tracker({ cell: 'valid', task: 'done' })

  test('changes the page but no question', () => {
    expect(renderDoc(after)).not.toBe(renderDoc(before))
    expect(allQuestions(after)).toEqual(allQuestions(before))
    for (const q of allQuestions(before))
      expect(questionHash(allQuestions(after).find((x) => x.id === q.id)!)).toBe(questionHash(q))
  })

  test('keeps answers answered, not out of date, and the seen markers current', () => {
    const a = answered(before)
    for (const q of allQuestions(after)) {
      expect(isAnswered(q, a.choices[q.id], 1)).toBe(true)
      expect(isOutOfDate(q, a.choices[q.id], 1)).toBe(false)
      expect(questionState(q, a, 1).status).toBe('answered')
      // The marker was stored from the original document; it still matches the edited one.
      expect(a.seen![q.id]).toBe(questionHash(allQuestions(before).find((x) => x.id === q.id)!))
      expect(a.choices[q.id]!.hash).toBe(a.seen![q.id])
      expect(questionHash(q)).toBe(a.seen![q.id])
    }
  })

  test('a save of the same answers on the edited document changes nothing', () => {
    const a = answered(before)
    // The page reloaded on the edited document sends what it computes from that document.
    const saved = recordAnswers(a, answered(after), allQuestions(after), 1, NOW)
    expect(saved.choices).toEqual(a.choices)
    expect(saved.seen).toEqual(a.seen)
  })

  test('a comment on a matrix row or a plan task is untouched by the edit', () => {
    const a = answered(before)
    a.comments = [
      { id: 'c1', node: 'lib-a', text: 'Readme?', at: T0, sent: T0 },
      { id: 'c2', node: 'tag', text: 'When?', at: T0, sent: T0 },
    ]
    const saved = recordAnswers(
      a,
      { ...answered(after), comments: structuredClone(a.comments) },
      allQuestions(after),
      1,
      NOW,
    )
    expect(saved.comments.map((c) => [c.id, c.node, c.text])).toEqual([
      ['c1', 'lib-a', 'Readme?'],
      ['c2', 'tag', 'When?'],
    ])
  })
})

describe('a revision bump with the questions unchanged', () => {
  const rev2 = tracker({ revision: 2, cell: 'valid', task: 'done' })

  test('keeps answers answered and seen markers current', () => {
    const a = answered(tracker())
    for (const q of allQuestions(rev2)) {
      expect(isAnswered(q, a.choices[q.id], 2)).toBe(true)
      expect(isOutOfDate(q, a.choices[q.id], 2)).toBe(false)
      expect(questionState(q, a, 2).status).toBe('answered')
    }
  })

  test('a changed answer after the bump is kept beside the old one, not folded into it', () => {
    const a = answered(tracker())
    const next = structuredClone(a)
    // The page stamps no revision on a changed answer here, so the server stamps the document's.
    const { revision: _r, ...order } = next.choices.order!
    next.choices.order = { ...order, selected: ['b'] }
    const sameRevision = recordAnswers(a, next, allQuestions(tracker()), 1, NOW)
    expect(sameRevision.choices.order!.history).toBeUndefined()
    const afterBump = recordAnswers(a, next, allQuestions(rev2), 2, NOW)
    expect(afterBump.choices.order!.history).toHaveLength(1)
    expect(afterBump.choices.order!.revision).toBe(2)
  })

  test('settles a reopen the agent replied to', () => {
    const c = {
      selected: ['a'],
      at: T0,
      reopened: { at: T0, revision: 1 },
      replies: [{ id: 'r', from: 'agent' as const, text: 'Fixed.', at: T1, revision: 1 }],
    }
    // Answered again after the reopen, the reply alone settles it.
    expect(reopenHolds({ ...c, at: T1 }, 1)).toBe(false)
    const unanswered = { ...c, selected: [] as string[] }
    expect(reopenHolds(unanswered, 1)).toBe(true)
    expect(reopenHolds(unanswered, 2)).toBe(false)
  })
})

describe('a revision bump with a question reworded', () => {
  test('marks the answer out of date, and the seen marker as changed', () => {
    const before = tracker()
    const a = answered(before)
    const reworded = tracker({ revision: 2 })
    const q = allQuestions(reworded).find((x) => x.id === 'order')!
    q.prompt = 'Which should go first?'
    expect(isOutOfDate(q, a.choices.order, 2)).toBe(true)
    expect(isAnswered(q, a.choices.order, 2)).toBe(false)
    // The unedited questions are still answered.
    const other = allQuestions(reworded).find((x) => x.id === 'tag-q')!
    expect(isAnswered(other, a.choices['tag-q'], 2)).toBe(true)
  })

  test('the same words without a bump are out of date as well: the hash decides, not revision', () => {
    const a = answered(tracker())
    const q = allQuestions(tracker()).find((x) => x.id === 'order')!
    q.prompt = 'Which should go first?'
    expect(isOutOfDate(q, a.choices.order, 1)).toBe(true)
  })

  test('closing, regrouping or moving a question is not an edit', () => {
    const a = answered(tracker())
    const q = allQuestions(tracker()).find((x) => x.id === 'docs-q')!
    q.about = 'tests'
    q.group = 'Other'
    q.status = 'closed'
    q.resolution = 'Settled.'
    expect(isOutOfDate(q, a.choices['docs-q'], 1)).toBe(false)
  })
})
