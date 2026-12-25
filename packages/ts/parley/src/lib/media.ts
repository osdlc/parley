/**
 * Live Storybook stories and screenshots, on a question, an option or a `story` block. A story is
 * embedded as `<storybook>/iframe.html?id=<id>`, laid out at its own width and scaled down to fit;
 * the page loads frames one at a time, because a Storybook dev server serves each story as hundreds
 * of modules and several at once exhaust the browser's request pool. A screenshot is a repo path
 * served by `/f/`, or `x/<file>` beside the document.
 */
import { ctl } from './page/icons.ts'
import { existsSync } from 'node:fs'
import { join, posix } from 'node:path'

import type { DocMeta, Media, Question, Shot, StoryRef } from './doc.ts'
import { encodePath, escapeHtml, webUrl } from './doc.ts'
import type { ShapeOf } from './guard.ts'
import { blockAt, isObject, itemAt, listOf } from './guard.ts'
import { mdTarget, mdText } from './md-text.ts'
import { checkRegions, REGION, regionLayer, regionsOf } from './regions.ts'
import { route } from './prose-kit.ts'

export const DEFAULT_STORY_WIDTH = 1440
export const DEFAULT_STORY_HEIGHT = 480
const STORY_ID = /^[a-z0-9][a-z0-9-]*--[a-z0-9][a-z0-9-]*$/
/** A shot or frame whose path ends so is a video. */
export const VIDEO = /\.(webm|mp4)$/i

/** A story written as an object. */
export const STORY_REF = {
  id: 'string',
  'title?': 'string',
  'globals?': 'string',
  'height?': 'number',
  'width?': 'number',
  'storybook?': 'string',
} satisfies ShapeOf<StoryRef>

/** A shot written as an object. */
export const SHOT = {
  path: 'string',
  'caption?': 'string',
  'id?': 'string',
  'regions?': listOf(REGION),
} satisfies ShapeOf<Shot>

/** The media fields a question, an option or a `story` block may carry. */
export const MEDIA = {
  'stories?': { list: { either: ['string', { shape: STORY_REF }] } },
  'shots?': { list: { either: ['string', { shape: SHOT }] } },
} satisfies ShapeOf<Media>

export function stories(m: Media | undefined): StoryRef[] {
  return (Array.isArray(m?.stories) ? m.stories : []).map((s) =>
    typeof s === 'string' ? { id: s } : s,
  )
}

export function shots(m: Media | undefined): Shot[] {
  return (Array.isArray(m?.shots) ? m.shots : []).map((s) =>
    typeof s === 'string' ? { path: s } : s,
  )
}

export function hasMedia(m: Media | undefined): boolean {
  return !!(m?.stories?.length || m?.shots?.length)
}

/**
 * The base a story embeds from: its own, or the document's. `serve --storybook` reaches here as the
 * document's, through `effective()` in compose.ts. Only an http(s) base counts; `check` rejects
 * any other, and a document served without it shows the story as having no Storybook.
 */
export function storyBase(ref: StoryRef, doc: Pick<DocMeta, 'storybook'>): string | undefined {
  return webUrl(ref.storybook ?? doc.storybook)?.replace(/\/+$/, '') || undefined
}

/** The frame, the frame as written (its caption kept) and the Storybook manager page for one story. */
export function storyUrls(
  ref: StoryRef,
  base: string,
): { frame: string; full: string; open: string } {
  const q = new URLSearchParams({ id: ref.id, viewMode: 'story' })
  if (ref.globals) q.set('globals', ref.globals)
  // The embedded frame asks the story to hide its own caption banner; Frame opens it as written.
  const embedded = new URLSearchParams(q)
  embedded.set('caption', 'hide')
  const globals = ref.globals ? `&globals=${encodeURIComponent(ref.globals)}` : ''
  return {
    frame: `${base}/iframe.html?${embedded}`,
    full: `${base}/iframe.html?${q}`,
    open: `${base}/?path=/story/${encodeURIComponent(ref.id)}${globals}`,
  }
}

/** Where the page loads a shot from: `x/…` stays beside the page, anything else goes through `/f/`. */
export function shotSrc(path: string): string {
  return path.startsWith('x/')
    ? `x/${encodePath(path.slice(2))}`
    : `${route('/f/')}${encodePath(path)}`
}

/** A frame size: a positive whole number of pixels, else the default. */
const pixels = (n: unknown, dflt: number) =>
  Number.isInteger(n) && (n as number) > 0 ? (n as number) : dflt

function storyHtml(ref: StoryRef, base: string | undefined): string {
  const name = `${escapeHtml(ref.title ?? ref.id)}${ref.globals ? ` · ${escapeHtml(ref.globals)}` : ''}`
  if (!base)
    return `<div class="frame"><div class="frame-bar"><span class="name">${name}</span></div><div class="frame-missing">No Storybook URL for <code>${escapeHtml(ref.id)}</code>. Set <code>storybook</code> on the document.</div></div>`
  const u = storyUrls(ref, base)
  const w = pixels(ref.width, DEFAULT_STORY_WIDTH)
  const h = pixels(ref.height, DEFAULT_STORY_HEIGHT)
  return `<div class="frame story" data-story-base="${escapeHtml(base)}"><div class="frame-bar"><span class="name">${name}</span><a href="${escapeHtml(u.open)}" target="_blank" rel="noopener">Storybook</a><a href="${escapeHtml(u.full)}" target="_blank" rel="noopener">Frame</a><button type="button" class="frame-expand" title="Expand">${ctl('expand', 'Expand')}</button></div><div class="stage-fit" data-w="${w}" data-h="${h}" style="aspect-ratio: ${w} / ${h}"><iframe data-src="${escapeHtml(u.frame)}" title="${escapeHtml(ref.title ?? ref.id)}" loading="lazy"></iframe></div></div>`
}

/** A shot id: the owner part of its regions' node ids, so it takes no dot. */
const SHOT_ID = /^[a-z0-9][a-z0-9-]*$/

/** A markdown image `![alt](src)`, or a plain link for a video. */
export const mediaLink = (src: string, alt: string): string =>
  `${VIDEO.test(src) ? '' : '!'}[${mdText(alt)}](${mdTarget(src)})`

/** A playable video, `src` already escaped; `label` is its escaped accessible name. */
export function videoTag(src: string, label = ''): string {
  return `<video src="${src}" controls muted${label ? ` aria-label="${label}"` : ''}></video>`
}

/** An image, with its region layer over it when it has one. */
export function stagedImage(img: string, layer: string): string {
  return layer ? `<span class="fig-stage">${img}${layer}</span>` : img
}

/** A `figure.fig` node: the image, then `figcaption` (markup, or empty). */
export function figureHtml(id: string, img: string, layer: string, figcaption: string): string {
  return `<figure class="fig" data-node="${escapeHtml(id)}">${stagedImage(img, layer)}${figcaption}</figure>`
}

/** `regions` is true where regions are drawn (a `story` block); elsewhere they are ignored. */
function shotHtml(shot: Shot, regions: boolean): string {
  const src = escapeHtml(shotSrc(String(shot.path ?? '')))
  const cap = shot.caption
    ? `<div class="frame-bar"><span class="name">${escapeHtml(shot.caption)}</span></div>`
    : ''
  const img = `<img src="${src}" alt="${escapeHtml(shot.caption ?? shot.path)}" loading="lazy">`
  const layer = regions && shot.id ? regionLayer(shot.id, shot.regions) : ''
  const body = VIDEO.test(shot.path)
    ? videoTag(src)
    : `<figure class="fig shot">${stagedImage(img, layer)}</figure>`
  return `<div class="frame shot">${cap}${body}</div>`
}

/** The media of one question, option or block, side by side; empty when it has none. */
export function mediaHtml(
  m: Media | undefined,
  doc: Pick<DocMeta, 'storybook'>,
  regions = false,
): string {
  if (!hasMedia(m)) return ''
  const items = [
    ...stories(m).map((s) => storyHtml(s, storyBase(s, doc))),
    ...shots(m).map((s) => shotHtml(s, regions)),
  ]
  return `<div class="media">${items.join('')}</div>`
}

/** The same media as markdown: a link per story, an image per shot. */
export function mediaMarkdown(
  m: Media | undefined,
  doc: Pick<DocMeta, 'storybook'>,
  pad = '',
): string[] {
  const out: string[] = []
  for (const s of stories(m)) {
    const base = storyBase(s, doc)
    out.push(
      `${pad}- Story: ${base ? `[${mdText(s.title ?? s.id)}](${mdTarget(storyUrls(s, base).open)})` : `\`${s.id}\``}`,
    )
  }
  for (const s of shots(m))
    out.push(`${pad}- ![${mdText(s.caption ?? s.path)}](${mdTarget(s.path)})`)
  return out
}

/** Problems in one media list: a story without an id, a bad size or base, an unsafe shot path. */
export function checkMedia(m: Media | undefined, where: string, regionsOk = false): string[] {
  const errors: string[] = []
  if (m?.stories !== undefined && !Array.isArray(m.stories))
    errors.push(`${where}: \`stories\` must be a list`)
  if (m?.shots !== undefined && !Array.isArray(m.shots))
    errors.push(`${where}: \`shots\` must be a list`)
  if (errors.length) return errors
  for (const [i, s] of stories(m).entries()) {
    const at = itemAt(where, 'stories', i, s)
    if (!s || typeof s.id !== 'string' || !STORY_ID.test(s.id))
      errors.push(`${at}: \`id\` must be a story id such as "explore-file-view--tabs-today"`)
    for (const k of ['width', 'height'] as const)
      if (s?.[k] !== undefined && !(Number.isInteger(s[k]) && s[k]! > 0))
        errors.push(`${at}: \`${k}\` must be a positive number of pixels`)
    if (s?.storybook !== undefined && !webUrl(s.storybook))
      errors.push(`${at}: \`storybook\` must be an http(s) URL`)
  }
  for (const [i, s] of shots(m).entries()) {
    if (!s || !safePath(s.path))
      errors.push(
        `${itemAt(where, 'shots', i, s)}: \`path\` must be a relative path from the repository root, or x/<file>`,
      )
    else errors.push(...checkShotRegions(s, itemAt(where, 'shots', i, s), regionsOk))
  }
  return errors
}

/** The `id` and `regions` of one shot: only in a story block, only on an image, and an id to name them. */
function checkShotRegions(s: Shot, at: string, regionsOk: boolean): string[] {
  const has = s.regions !== undefined
  if (s.id === undefined && !has) return []
  if (!regionsOk) return [`${at}: \`id\` and \`regions\` on a shot work in a \`story\` block only`]
  const errors: string[] = []
  if (s.id !== undefined && !SHOT_ID.test(s.id))
    errors.push(`${at}: \`id\` "${s.id}" must be lower case letters, digits and dashes`)
  if (has && s.id === undefined)
    errors.push(`${at}: \`regions\` need an \`id\` on the shot, the start of each region's node id`)
  if (has && VIDEO.test(s.path)) errors.push(`${at}: \`regions\` cannot mark a video`)
  return [...errors, ...checkRegions(s.regions, at)]
}

/** The node ids of a media list's shots: each shot id, and once each, its regions' ids. */
export function shotNodeIds(m: Media | undefined): string[] {
  return shots(m).flatMap((s) =>
    s.id ? [s.id, ...new Set(regionsOf(s.regions).map((r) => `${s.id}.${r.id}`))] : [],
  )
}

/** A relative path with no scheme, no leading slash and no `..` segment. */
export function safePath(p: unknown): p is string {
  return (
    typeof p === 'string' &&
    !!p &&
    // No lone surrogate: it would break the render and the URL.
    !/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(p) &&
    !/^[a-z][a-z0-9+.-]*:/i.test(p) &&
    !p.startsWith('/') &&
    // x/crops/ holds the viewer's region snapshots only.
    !p.startsWith('x/crops/') &&
    !posix.normalize(p).split('/').includes('..')
  )
}

/** Every media list in a document: each question's and option's, and each `story` block's. */
export function allMedia(
  doc: { blocks?: unknown },
  questions: { q: Question; at: string }[],
): { where: string; m: Media }[] {
  const out: { where: string; m: Media }[] = []
  ;(Array.isArray(doc.blocks) ? doc.blocks : []).forEach((b, i) => {
    if (isObject(b) && b.type === 'story') out.push({ where: blockAt(i, b), m: b as Media })
  })
  for (const { q, at } of questions) {
    out.push({ where: at, m: q })
    ;(Array.isArray(q.options) ? q.options : []).forEach((o, i) => {
      if (isObject(o)) out.push({ where: itemAt(at, 'options', i, o), m: o })
    })
  }
  return out
}

/** Where a media path lives on disk: `x/…` beside the document, anything else under the checkout. */
export function mediaFile(path: string, docDir: string, root: string): string {
  return path.startsWith('x/') ? join(docDir, path) : join(root, path)
}

/** Shots whose file is missing. */
export function missingShots(
  lists: { where: string; m: Media }[],
  docDir: string,
  root: string,
): string[] {
  const errors: string[] = []
  for (const { where, m } of lists)
    shots(m).forEach((s, i) => {
      if (!isObject(s) || !safePath(s.path)) return
      if (!existsSync(mediaFile(s.path, docDir, root)))
        errors.push(`${itemAt(where, 'shots', i, s)}: ${s.path} does not exist`)
    })
  return errors
}

/** One media file a block names: where it is written, its path, and the keepable unit it belongs to. */
export interface BlockMedia {
  /** The place prefix `check` writes (`blocks[1] (figure f).src` style). */
  at: string
  src: unknown
  /** The block id, or `<finding id>.<evidence id>` for evidence: the unit a reviewer keeps or drops. */
  unit: string
  /** The finding's id for an evidence entry, so keeping the finding covers it. */
  parent?: string
}

/**
 * Every file the blocks name outside questions and `story` blocks: a figure's `src`, the frames of
 * `steps` blocks, and the evidence `src` and frames of `finding` blocks. `missingFigures` checks
 * them on disk and `lib/keep.ts` groups them by unit.
 */
export function blockMedia(blocks: unknown[]): BlockMedia[] {
  const out: BlockMedia[] = []
  const frames = (at: string, list: unknown, unit: string, parent?: string) =>
    (Array.isArray(list) ? list : []).forEach((f, j) => {
      if (isObject(f))
        out.push({
          at: itemAt(at, 'frames', j, f),
          src: f.src,
          unit,
          ...(parent ? { parent } : {}),
        })
    })
  blocks.forEach((b, i) => {
    if (!isObject(b)) return
    const id = typeof b.id === 'string' ? b.id : ''
    if (b.type === 'figure') out.push({ at: blockAt(i, b), src: b.src, unit: id })
    else if (b.type === 'steps') frames(blockAt(i, b), b.frames, id)
    else if (b.type === 'finding' && Array.isArray(b.evidence))
      b.evidence.forEach((e, j) => {
        if (!isObject(e)) return
        const at = itemAt(blockAt(i, b), 'evidence', j, e)
        const unit = `${id}.${typeof e.id === 'string' ? e.id : ''}`
        if (e.src !== undefined) out.push({ at, src: e.src, unit, parent: id })
        frames(at, e.frames, unit, id)
      })
  })
  return out
}

/**
 * Figures, the frames of `steps` blocks and the evidence and frames of `finding` blocks whose file
 * is missing. A path without `x/` whose file sits in `x/` beside the document gets a hint.
 */
export function missingFigures(blocks: unknown[], docDir: string, root: string): string[] {
  const errors: string[] = []
  for (const { at, src } of blockMedia(blocks)) {
    if (!safePath(src) || existsSync(mediaFile(src, docDir, root))) continue
    const beside = !src.startsWith('x/') && existsSync(join(docDir, 'x', src))
    errors.push(
      `${at}: \`src\` ${src} does not exist${beside ? `; it is in x/ beside the document, so write x/${src}` : ''}`,
    )
  }
  return errors
}
