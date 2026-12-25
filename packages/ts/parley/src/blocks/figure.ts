/** One image with a caption. `src` takes a shot's form: `x/<file>` beside the document, or a repo path. Its detail folds under it. */
import type { BlockOut } from '../lib/doc.ts'
import { escapeHtml, prose, webUrl } from '../lib/doc.ts'
import type { ShapeOf } from '../lib/guard.ts'
import { listOf } from '../lib/guard.ts'
import { mdProse, mdTarget, mdText, parts } from '../lib/md-kit.ts'
import { figureHtml, mediaLink, safePath, shotSrc } from '../lib/media.ts'
import {
  checkRegions,
  REGION,
  regionLayer,
  regionNodeIds,
  regionRows,
  regionsMarkdown,
  regionTitles,
} from '../lib/regions.ts'
import type { BlockBase, FigureBlock } from './types.ts'
import { defineBlock } from './define.ts'

export const shape = {
  src: 'string',
  alt: 'string',
  'caption?': 'string',
  'detail?': 'string',
  'href?': 'string',
  'regions?': listOf(REGION),
} satisfies ShapeOf<Omit<FigureBlock, keyof BlockBase>>

export function render(b: FigureBlock): BlockOut {
  // `check` rejects any other href; a document served without it drops the link.
  const href = webUrl(b.href)
  const img = `<img src="${escapeHtml(shotSrc(String(b.src ?? '')))}" alt="${escapeHtml(b.alt)}" loading="lazy">`
  const layer = regionLayer(b.id, b.regions)
  const figcaption =
    b.caption || href
      ? `<figcaption>${escapeHtml(b.caption ?? '')}${href ? ` <a href="${escapeHtml(href)}" target="_blank" rel="noopener">Open the live version ↗</a>` : ''}</figcaption>`
      : ''
  const left = figureHtml(b.id, img, layer, figcaption)
  const title = b.title ?? b.caption ?? b.alt
  const detail = prose(b.detail) + regionRows(b.id, b.regions)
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
    ...regionTitles(b.id, b.regions, b.id),
  }
}

export function check(b: FigureBlock, at: string): string[] {
  const errors: string[] = []
  if (!safePath(b.src))
    errors.push(
      `${at}: \`src\` must be x/<file> beside the document or a path from the repository root`,
    )
  if (b.href !== undefined && !webUrl(b.href)) errors.push(`${at}: \`href\` must be an http(s) URL`)
  errors.push(...checkRegions(b.regions, at))
  return errors
}

export function nodeIds(b: FigureBlock): string[] {
  return regionNodeIds(b.id, b.regions)
}

export function markdown(b: FigureBlock): string {
  return parts(
    mediaLink(b.src, b.alt),
    b.caption ? `${mdText(b.caption)}${b.href ? ` ([live](${mdTarget(b.href)}))` : ''}` : '',
    b.detail ? mdProse(b.detail) : '',
    regionsMarkdown(b.id, b.regions).join('\n'),
  )
}

export default defineBlock<FigureBlock>({
  type: 'figure',
  category: 'media',
  tags: ['media', 'ui'],
  summary: 'One image with a caption.',
  example: {
    id: 'mockup',
    type: 'figure',
    src: 'x/mockup.png',
    alt: 'The new checkout form, with the address fields on one row',
  },
  shape,
  render,
  check,
  markdown,
  nodeIds,
})
