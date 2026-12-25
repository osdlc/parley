/**
 * The answers file in memory, from `@osdlc/parley/page`: start one, read what the reviewer sent,
 * reply to it and print the digest the agent reads. The page entry has no Node import, so this is
 * what a browser tool imports too.
 */
import { expect, test } from 'vitest'

import {
  addReply,
  allQuestions,
  digest,
  emptyAnswers,
  escapeHtml,
  sentItems,
} from '@osdlc/parley/page'

import { pickACache } from './pick-a-cache.ts'

const at = '2026-10-18T09:00:00.000Z'

test('an answers object starts empty, with no verdict', () => {
  const answers = emptyAnswers('pick-a-cache')
  expect(answers).toMatchObject({ doc: 'pick-a-cache', verdict: 'reviewing', comments: [] })
  expect(answers.choices).toEqual({})
})

test('read what the reviewer sent, reply to it, and print the digest', () => {
  const answers = emptyAnswers('pick-a-cache')
  answers.choices['cache'] = { selected: ['redis'], at }
  answers.comments.push({
    id: 'c1',
    node: 'why',
    text: 'Is 900 ms the p95 or the p99?',
    at,
    sent: at,
  })

  const questions = allQuestions(pickACache)
  expect(questions.map((q) => q.id)).toEqual(['cache'])

  // Revision 1 is the document's: `revision` is absent, which counts as 1.
  const waiting = sentItems(answers, questions, 1)
  expect(waiting).toHaveLength(1)
  expect(waiting[0]).toMatchObject({ item: 'why' })
  expect(waiting[0]!.replied).toBe(false)
  expect(digest('pick-a-cache', answers, questions, 1)).toContain('waiting for a reply: 1')

  const added = addReply(answers, 'c1', {
    id: 'm1',
    from: 'agent',
    text: 'The p95.',
    at,
    action: 'answered',
  })
  expect(added).toBe(true)
  expect(addReply(answers, 'no-such-thread', { id: 'm2', from: 'agent', text: 'x', at })).toBe(
    false,
  )
  expect(sentItems(answers, questions, 1)[0]!.replied).toBe(true)

  const text = digest('pick-a-cache', answers, questions, 1)
  expect(text).toContain('answered: Redis')
  expect(text).toContain('waiting for a reply: 0')
})

test('escape a value before it goes into HTML', () => {
  expect(escapeHtml('<b a="1">&</b>')).toBe('&lt;b a=&quot;1&quot;&gt;&amp;&lt;/b&gt;')
  expect(escapeHtml(undefined)).toBe('')
})
