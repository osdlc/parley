/** Documents and answers for the question meter's tests and shots. */
import type { ParleyDoc } from '../src/lib/compose.ts'
import { emptyAnswers } from '../src/lib/doc.ts'

export const DESIGN = 'orders-design-review'
const AT = '2026-10-16T00:00:00.000Z'

/**
 * The design review's answers: the first question answered, the second asked back, the fourth
 * changed since the reviewer looked at it, and one comment.
 */
export function designAnswers() {
  return {
    ...emptyAnswers(DESIGN),
    comments: [{ id: 'c-1', node: 'op-backfill', text: 'How long are rows locked?', at: AT }],
    seen: { 'q-refund-source': 'an-older-hash' },
    choices: {
      'q-enum-vs-table': { selected: ['table'], at: AT },
      'q-batch': { selected: [], ask: 'What is the write load at peak?', at: AT },
    },
  }
}

/**
 * The design review with `n` text questions `q-1` … `q-n` in place of its own, every third one
 * answered, every seventh asked back, and `q-2` closed by the agent.
 */
export function manyQuestions(doc: ParleyDoc, n: number) {
  const id = `${DESIGN}-many`
  const questions = Array.from({ length: n }, (_, i) => ({
    id: `q-${i + 1}`,
    prompt: `Question number ${i + 1} about the orders schema?`,
    kind: 'text' as const,
    ...(i === 1 ? { status: 'closed' as const, resolution: 'Settled in the call.' } : {}),
  }))
  const choices: Record<string, unknown> = {}
  for (let i = 1; i <= n; i++)
    if (i % 3 === 0) choices[`q-${i}`] = { selected: [], note: `answer ${i}`, at: AT }
    else if (i % 7 === 0) choices[`q-${i}`] = { selected: [], ask: `why ${i}?`, at: AT }
  return {
    doc: { ...doc, id, title: 'Orders schema with many questions', questions } as ParleyDoc,
    answers: { ...emptyAnswers(id), choices },
  }
}
