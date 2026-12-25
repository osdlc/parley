/**
 * A heading that starts a section of the document. The blocks after it belong to it until the
 * next heading at the same or a higher level, so sections nest; the contents tree folds each one.
 */
import type { BlockOut } from '../lib/doc.ts'
import { escapeHtml } from '../lib/doc.ts'
import type { ShapeOf } from '../lib/guard.ts'
import type { BlockBase, HeadingBlock } from './types.ts'
import { defineBlock } from './define.ts'

export const LEVELS = [1, 2, 3] as const

export const shape = { 'level?': 'number' } satisfies ShapeOf<Omit<HeadingBlock, keyof BlockBase>>

/** The heading's level, 1 when it is missing or out of range. */
export const levelOf = (b: HeadingBlock): 1 | 2 | 3 =>
  (LEVELS as readonly unknown[]).includes(b.level) ? b.level! : 1

export function render(b: HeadingBlock): BlockOut {
  const level = levelOf(b)
  const title = b.title ?? ''
  return {
    left: `<h${level + 1} class="sec-head lvl-${level}" data-node="${escapeHtml(b.id)}">${escapeHtml(title)}</h${level + 1}>`,
    sections: [{ id: b.id, title, html: '', level, source: b.source }],
  }
}

export function check(b: HeadingBlock, at: string): string[] {
  const errors: string[] = []
  if (typeof b.title !== 'string' || !b.title.trim())
    errors.push(`${at}: a heading needs a \`title\``)
  if (b.level !== undefined && !(LEVELS as readonly unknown[]).includes(b.level))
    errors.push(`${at}: \`level\` must be 1, 2 or 3`)
  return errors
}

/** The heading itself is written by `renderMarkdown`, one level deeper than its parent's. */
export function markdown(): string {
  return ''
}

export default defineBlock<HeadingBlock>({
  type: 'heading',
  category: 'writing',
  tags: ['text'],
  summary: 'A heading that starts a section; sections nest.',
  example: {
    id: 'sec-migration',
    type: 'heading',
    title: 'The migration',
    level: 1,
  },
  shape,
  render,
  check,
  markdown,
})
