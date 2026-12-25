/**
 * A folder of documents in every index state, for the index tests and shots: two wait on the
 * reviewer (one with two new replies, and a third on a removed node that does not count), two on
 * the agent (a send with no reply, changes requested), one approved, and one explanatory document
 * with no answers file.
 */
import { copyFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { emptyAnswers, type Answers } from '../src/lib/doc.ts'

export const AT = '2026-10-20T10:00:00.000Z'
const EXAMPLES = join(import.meta.dirname, '..', 'examples')

const reply = (id: string, text: string) => ({ id, from: 'agent' as const, text, at: AT })

export const FIXTURE: Record<string, { from: string; answers?: Partial<Answers> }> = {
  'orders-design-review': {
    from: 'sql/orders-design-review.json',
    answers: {
      updated: '2026-10-21T09:31:00.000Z',
      choices: { 'q-batch': { selected: ['10k'], at: AT } },
      comments: [
        {
          id: 'c1',
          node: 'intro',
          text: 'Measured on production?',
          at: AT,
          sent: AT,
          replies: [reply('m1', 'Yes, on a replica.'), reply('m2', 'Numbers are in the table.')],
        },
        // On a node the document no longer has: the page does not show it, so neither does the index.
        {
          id: 'c2',
          node: 'gone-node',
          text: 'And this part?',
          at: AT,
          sent: AT,
          replies: [reply('m3', 'Removed.')],
        },
      ],
    },
  },
  'model-routing': {
    from: 'routing/model-routing.json',
    answers: {
      updated: '2026-10-21T08:12:00.000Z',
      comments: [
        {
          id: 'c1',
          node: 'why',
          text: 'Why this order?',
          at: AT,
          sent: AT,
          replies: [reply('m1', 'Cheapest first.')],
        },
      ],
      seenReplies: { m1: AT },
    },
  },
  'orders-change': {
    from: 'sql/orders-change.json',
    answers: {
      updated: '2026-10-20T15:02:00.000Z',
      comments: [{ id: 'c1', node: 'motivation', text: 'What about old rows?', at: AT, sent: AT }],
    },
  },
  'orders-query': {
    from: 'sql/orders-query.json',
    answers: {
      updated: '2026-10-20T17:40:00.000Z',
      verdict: 'changes-requested',
      finished: '2026-10-20T17:40:00.000Z',
      choices: { 'q-rank-fn': { selected: ['dense'], at: AT } },
    },
  },
  'orders-schema': {
    from: 'sql/orders-schema.json',
    answers: {
      updated: '2026-10-17T09:05:00.000Z',
      verdict: 'approved',
      finished: '2026-10-17T09:05:00.000Z',
      choices: { 'q-refund-source': { selected: ['view'], at: AT } },
    },
  },
  'orders-query-explained': { from: 'sql/orders-query-explained.json' },
}

/** Writes the fixture's documents and answers files into `dir`. */
export function writeFixture(dir: string): void {
  for (const [id, { from, answers }] of Object.entries(FIXTURE)) {
    copyFileSync(join(EXAMPLES, from), join(dir, `${id}.json`))
    if (answers)
      writeFileSync(
        join(dir, `${id}.answers.json`),
        JSON.stringify({ ...emptyAnswers(id), ...answers }),
      )
  }
}
