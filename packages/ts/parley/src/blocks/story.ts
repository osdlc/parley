/** Live Storybook stories and screenshots side by side, with a caption. Its detail folds under it. */
import type { BlockOut } from '../lib/doc.ts'
import { escapeHtml, prose } from '../lib/doc.ts'
import { mdProse, mdText, parts } from '../lib/md-kit.ts'
import type { ShapeOf } from '../lib/guard.ts'
import {
  checkMedia,
  hasMedia,
  MEDIA,
  mediaHtml,
  mediaMarkdown,
  shotNodeIds,
  shots,
} from '../lib/media.ts'
import { regionRows, regionsMarkdown, regionTitles } from '../lib/regions.ts'
import type { RenderContext } from './define.ts'
import type { BlockBase, StoryBlock } from './types.ts'
import { defineBlock } from './define.ts'

export const shape = {
  ...MEDIA,
  'caption?': 'string',
  'detail?': 'string',
} satisfies ShapeOf<Omit<StoryBlock, keyof BlockBase>>

export function render(b: StoryBlock, ctx: RenderContext): BlockOut {
  const left = `<div class="story-block" data-node="${escapeHtml(b.id)}">${mediaHtml(b, ctx.doc, true)}${b.caption ? `<p class="story-cap">${escapeHtml(b.caption)}</p>` : ''}</div>`
  const title = b.title ?? b.caption ?? b.id
  const detail =
    prose(b.detail) +
    shots(b)
      .map((s) => (s.id ? regionRows(s.id, s.regions) : ''))
      .join('')
  const named = shots(b).filter((s) => s.id)
  return {
    left,
    sections: [
      {
        id: b.id,
        title,
        html: detail ? `<h2>${escapeHtml(title)}</h2>${detail}` : '',
        source: b.source,
      },
    ],
    titles: Object.assign({}, ...named.map((s) => regionTitles(s.id!, s.regions, b.id).titles)),
    within: Object.assign({}, ...named.map((s) => regionTitles(s.id!, s.regions, b.id).within)),
  }
}

export function nodeIds(b: StoryBlock): string[] {
  return shotNodeIds(b)
}

export function check(b: StoryBlock, at: string): string[] {
  const errors = checkMedia(b, at, true)
  if (!errors.length && !hasMedia(b)) errors.push(`${at}: needs at least one story or shot`)
  return errors
}

export function markdown(b: StoryBlock, ctx?: RenderContext): string {
  return parts(
    mediaMarkdown(b, ctx?.doc ?? {}).join('\n'),
    shots(b)
      .flatMap((s) => (s.id ? regionsMarkdown(s.id, s.regions) : []))
      .join('\n'),
    b.caption ? mdText(b.caption) : '',
    b.detail ? mdProse(b.detail) : '',
  )
}

export default defineBlock<StoryBlock>({
  type: 'story',
  category: 'media',
  tags: ['media', 'ui', 'storybook'],
  summary: 'Live Storybook stories and screenshots side by side.',
  example: {
    id: 'states',
    type: 'story',
    shots: ['x/empty-state.png'],
  },
  shape,
  render,
  check,
  markdown,
  nodeIds,
})
