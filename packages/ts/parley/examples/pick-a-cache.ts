/** The document of the README's "Your first document", for the library examples to run on. */
import type { ParleyDoc } from '@osdlc/parley'

export const pickACache: ParleyDoc = {
  id: 'pick-a-cache',
  title: 'Which cache should the orders API use?',
  created: '2026-10-18',
  blocks: [{ id: 'why', type: 'prose', text: 'Order reads take 900 ms at peak.' }],
  questions: [
    {
      id: 'cache',
      prompt: 'Which cache should we use?',
      kind: 'single',
      recommended: 'redis',
      options: [
        { id: 'redis', title: 'Redis', detail: 'We already run it for sessions.' },
        { id: 'memory', title: 'In-process memory', detail: 'Each server keeps its own copy.' },
      ],
    },
  ],
}
