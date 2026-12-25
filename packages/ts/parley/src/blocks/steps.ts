/**
 * A slide show of images or short videos, one frame at a time. Each frame is a node
 * `<block id>.<frame id>` and each region on an image frame `<block id>.<frame id>.<region id>`.
 * The server draws every frame, stacked and numbered; the page script shows one at a time.
 */
import type { BlockOut } from '../lib/doc.ts'
import { escapeHtml, prose } from '../lib/doc.ts'
import type { ShapeOf } from '../lib/guard.ts'
import { itemAt, listOf, NODE } from '../lib/guard.ts'
import { mdProse, mdText, parts } from '../lib/md-kit.ts'
import { figureHtml, mediaLink, safePath, shotSrc, VIDEO, videoTag } from '../lib/media.ts'
import {
  checkRegions,
  REGION,
  regionLayer,
  regionNodeIds,
  regionRows,
  regionsMarkdown,
  regionTitles,
} from '../lib/regions.ts'
import type { BlockBase, StepsBlock, StepsFrame } from './types.ts'
import { defineBlock } from './define.ts'

export const shape = {
  frames: listOf({
    ...NODE,
    src: 'string',
    alt: 'string',
    'caption?': 'string',
    'detail?': 'string',
    'regions?': listOf(REGION),
  } satisfies ShapeOf<StepsFrame>),
  'caption?': 'string',
  'detail?': 'string',
} satisfies ShapeOf<Omit<StepsBlock, keyof BlockBase>>

/** Dot-free: the id is the middle segment of a region node id, so frame and evidence ids share the rule. */
export const FRAME_ID = /^[a-z0-9][a-z0-9-]*$/

const frames = (b: StepsBlock): StepsFrame[] => (Array.isArray(b.frames) ? b.frames : [])
const node = (owner: string, f: StepsFrame) => `${owner}.${f.id}`
const nameOf = (f: StepsFrame) => f.caption ?? f.alt

/** One image or video as the node `id`: a `.fig` with its regions, or a video figure. */
export function mediaFigure(
  id: string,
  m: { src: string; alt: string; caption?: string | undefined; regions?: unknown },
): string {
  const src = escapeHtml(shotSrc(String(m.src ?? '')))
  const cap = m.caption ? `<figcaption>${escapeHtml(m.caption)}</figcaption>` : ''
  return VIDEO.test(m.src)
    ? `<figure class="steps-vid" data-node="${escapeHtml(id)}">${videoTag(src, escapeHtml(m.alt))}${cap}</figure>`
    : figureHtml(
        id,
        `<img src="${src}" alt="${escapeHtml(m.alt)}" loading="lazy">`,
        regionLayer(id, m.regions),
        cap,
      )
}

/**
 * The frames as one `.steps` node `owner`; each frame is the node `<owner>.<frame id>`. A
 * finding's evidence frames get Prev and Next too, since the page script finds the node by class.
 */
export function stepsHtml(owner: string, list: StepsFrame[], caption?: string): string {
  const items = list.map((f) => `<li class="steps-frame">${mediaFigure(node(owner, f), f)}</li>`)
  return `<div class="steps" data-node="${escapeHtml(owner)}"><ol class="steps-list">${items.join('')}</ol>${caption ? `<p class="steps-cap">${escapeHtml(caption)}</p>` : ''}</div>`
}

/** A titled part of a details-pane section, itself the node `id`. */
export const subSection = (id: string, title: string, inner: string): string =>
  `<section><h3 class="sub" data-node="${escapeHtml(id)}">${escapeHtml(title)}</h3>${inner}</section>`

/** The details-pane rows of the frames: a heading per frame, its detail and its regions. */
export function frameRows(owner: string, list: StepsFrame[]): string {
  return list
    .map((f, i) => {
      const inner = prose(f.detail) + regionRows(node(owner, f), f.regions)
      return subSection(node(owner, f), `${i + 1}. ${nameOf(f)}`, inner)
    })
    .join('')
}

/** Titles for the frame and region nodes, and the section `within` that lists each. */
export function frameTitles(
  owner: string,
  list: StepsFrame[],
  section: string,
): { titles: Record<string, string>; within: Record<string, string> } {
  const titles: Record<string, string> = {}
  const within: Record<string, string> = {}
  for (const f of list) {
    titles[node(owner, f)] = nameOf(f)
    within[node(owner, f)] = section
    const r = regionTitles(node(owner, f), f.regions, section)
    Object.assign(titles, r.titles)
    Object.assign(within, r.within)
  }
  return { titles, within }
}

export function render(b: StepsBlock): BlockOut {
  const list = frames(b)
  const left = stepsHtml(b.id, list, b.caption)
  const title = b.title ?? b.caption ?? b.id
  const detail = prose(b.detail) + frameRows(b.id, list)
  return {
    left,
    sections: [
      {
        id: b.id,
        title,
        html: `<h2>${escapeHtml(title)}</h2>${detail}`,
        source: b.source,
      },
    ],
    ...frameTitles(b.id, list, b.id),
  }
}

/** Problems in a frame list: the count, ids, paths and regions. `at` is the owner's place. */
export function checkFrames(list: StepsFrame[], at: string): string[] {
  const errors: string[] = []
  if (list.length < 2) errors.push(`${at}: \`frames\` needs at least 2 frames`)
  const seen = new Set<string>()
  for (const [i, f] of list.entries()) {
    const where = itemAt(at, 'frames', i, f)
    if (!FRAME_ID.test(f.id))
      errors.push(`${where}: \`id\` "${f.id}" must be lower case letters, digits and dashes`)
    else if (seen.has(f.id)) errors.push(`${where}: frame id "${f.id}" is listed twice`)
    seen.add(f.id)
    if (!safePath(f.src))
      errors.push(
        `${where}: \`src\` must be x/<file> beside the document or a path from the repository root`,
      )
    else if (f.regions !== undefined && VIDEO.test(f.src))
      errors.push(`${where}: \`regions\` cannot mark a video`)
    errors.push(...checkRegions(f.regions, where))
  }
  return errors
}

export const check = (b: StepsBlock, at: string): string[] => checkFrames(frames(b), at)

export function nodeIds(b: StepsBlock): string[] {
  return frameNodeIds(b.id, frames(b))
}

export const frameNodeIds = (owner: string, list: StepsFrame[]): string[] =>
  list.flatMap((f) => [node(owner, f), ...regionNodeIds(node(owner, f), f.regions)])

/** The frames as a numbered list. */
export function framesMarkdown(owner: string, list: StepsFrame[]): string {
  return list
    .map((f, i) => {
      const link = mediaLink(f.src, f.alt)
      const regions = regionsMarkdown(node(owner, f), f.regions, '   ')
      return [
        `${i + 1}. ${link}${f.caption ? `\n   ${mdText(f.caption)}` : ''}`,
        f.detail ? `   ${mdProse(f.detail).replaceAll('\n', '\n   ')}` : '',
        ...regions,
      ]
        .filter(Boolean)
        .join('\n')
    })
    .join('\n')
}

export function markdown(b: StepsBlock): string {
  return parts(
    framesMarkdown(b.id, frames(b)),
    b.caption ? mdText(b.caption) : '',
    b.detail ? mdProse(b.detail) : '',
  )
}

/** Without script every frame shows, stacked and numbered; the page script marks the block `.js` and shows one. */
export const css = `\
.steps-list{margin:0;padding-left:1.6em;display:grid;gap:14px}
.steps-frame::marker{color:var(--muted);font-weight:600}
.steps figure{margin:0}
.steps-vid video{display:block;max-width:100%;height:auto;border-radius:var(--radius-sm)}
.steps-vid.on{outline:2px solid var(--accent);outline-offset:2px}
.steps-vid figcaption{font-size:12px;color:var(--muted);padding:8px 4px 2px}
.steps-cap{margin:8px 0 0;font-size:13px}
.steps-bar{display:flex;align-items:center;gap:10px;margin-bottom:8px}
.steps-bar button{padding:2px 12px;border:1px solid var(--line-strong);border-radius:var(--radius-sm);background:var(--pane);color:var(--fg);cursor:pointer}
.steps-bar button:disabled{opacity:.45;cursor:default}
.steps-n{font-size:12.5px;color:var(--muted);font-variant-numeric:tabular-nums}
@media screen{.steps.js .steps-list{padding-left:0;list-style:none}.steps.js .steps-frame:not(.cur){display:none}}
.steps:focus-visible{outline:2px solid var(--accent);outline-offset:4px}
@media print{.steps-bar{display:none}}
`

export default defineBlock<StepsBlock>({
  type: 'steps',
  category: 'media',
  tags: ['media', 'ui'],
  summary: 'A slide show of images or short videos, one frame at a time.',
  example: {
    id: 'checkout-flow',
    type: 'steps',
    frames: [
      { id: 'cart', src: 'x/cart.png', alt: 'The cart with two items', caption: 'The cart' },
      { id: 'pay', src: 'x/pay.png', alt: 'The payment form', caption: 'Payment' },
    ],
  },
  shape,
  render,
  check,
  markdown,
  nodeIds,
  css,
})
