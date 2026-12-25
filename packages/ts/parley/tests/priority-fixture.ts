/** A document whose questions carry priorities, for the priority tests and shots. */
import type { ParleyDoc } from '../src/lib/compose.ts'

export const PRIORITY_DOC = 'priority-review'

const text = (id: string, prompt: string, over: Record<string, unknown> = {}) => ({
  id,
  prompt,
  kind: 'text' as const,
  ...over,
})

/** Normal, low, high, normal, high: the page lists the two high ones first, in document order. */
export const priorityDoc: ParleyDoc = {
  id: PRIORITY_DOC,
  title: 'Priority review',
  created: '2026-10-23',
  blocks: [
    { type: 'prose', id: 'intro', title: 'Intro', text: 'What we are building.' },
    { type: 'prose', id: 'risks', title: 'Risks', text: 'What could go wrong.' },
  ],
  questions: [
    text('q-name', 'What should it be called?', { about: 'intro' }),
    text('q-colour', 'Which colour is the button?', { about: 'intro', priority: 'low' }),
    text('q-data', 'Can we delete the old data?', { about: 'risks', priority: 'high' }),
    text('q-owner', 'Who owns the rollout?', { about: 'risks' }),
    text('q-date', 'Is the launch date firm?', { about: 'intro', priority: 'high' }),
  ],
} as ParleyDoc

export const BLOCKING_DOC = 'blocking-review'

/** Normal, high, blocking, low: the page lists the blocking one first, then the high one. */
export const blockingDoc: ParleyDoc = {
  id: BLOCKING_DOC,
  title: 'Blocking review',
  created: '2026-10-23',
  blocks: priorityDoc.blocks,
  questions: [
    text('q-name', 'What should it be called?', { about: 'intro' }),
    text('q-data', 'Can we delete the old data?', { about: 'risks', priority: 'high' }),
    text('q-stop', 'May we take the site down for an hour?', {
      about: 'risks',
      priority: 'blocking',
    }),
    text('q-colour', 'Which colour is the button?', { about: 'intro', priority: 'low' }),
  ],
} as ParleyDoc
