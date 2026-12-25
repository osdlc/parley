/**
 * Questions at the point in the reading they belong to. The reading shows a link to each; the
 * question itself is answered in the Questions tab. The block is a node, with a compact Threads
 * row that exists for comments on its words.
 */
import type { BlockOut, Question } from '../lib/doc.ts'
import type { ShapeOf } from '../lib/guard.ts'
import { questionMarkdown } from '../lib/md-kit.ts'
import { questionLink } from '../lib/page/questions.ts'
import type { RenderContext } from './define.ts'
import type { BlockBase, QuestionBlock } from './types.ts'
import { defineBlock } from './define.ts'

/** Each question is checked on its own, with the document's (`checkDoc`). */
export const shape = { questions: { list: 'object' } } satisfies ShapeOf<
  Omit<QuestionBlock, keyof BlockBase>
>

export function render(b: QuestionBlock): BlockOut {
  const title = b.title ?? (b.questions[0]?.prompt ?? b.id).split(/\s+/).slice(0, 6).join(' ')
  return {
    left: `<div class="ask-block">${b.questions.map(questionLink).join('')}</div>`,
    sections: [{ id: b.id, title, html: '' }],
  }
}

export function check(b: QuestionBlock, at: string): string[] {
  return b.questions.length ? [] : [`${at}: needs at least one question`]
}

/** The questions this block places; compose validates and numbers them with the rest. */
export function questions(b: QuestionBlock): Question[] {
  return b.questions
}

export function markdown(b: QuestionBlock, ctx?: RenderContext): string {
  return b.questions.map((q, i) => questionMarkdown(q, i + 1, ctx?.doc)).join('\n')
}

/** The question the `question` and `tradeoffs` examples share. */
export const STORE_QUESTION: Question = {
  id: 'q-store',
  prompt: 'Where should drafts be stored?',
  kind: 'single',
  options: [
    { id: 'db', title: 'In the database' },
    { id: 'local', title: 'In the browser' },
  ],
}

export default defineBlock<QuestionBlock>({
  type: 'question',
  category: 'decisions',
  tags: ['decision'],
  summary: 'Questions placed in the reading.',
  example: { id: 'decide', type: 'question', questions: [STORE_QUESTION] },
  shape,
  render,
  check,
  markdown,
  questions,
})
