/**
 * Boxes the agent marks on a figure or on a shot in a `story` block, and the reader of the boxes
 * reviewers draw (`fragmentBox`). Each agent box is a node `<owner id>.<region id>`. The server
 * draws the boxes over the image, so they need no script; the owner's details list them, and a
 * comment on one goes through the usual node comment flow.
 */
import type { Region } from './doc.ts'
import { escapeHtml, prose } from './doc.ts'
import { idMark, mdLine, mdText } from './md-text.ts'
import type { ShapeOf } from './guard.ts'
import { isObject, itemAt } from './guard.ts'

const REGION_ID = /^[a-z0-9][a-z0-9-]*$/

export const REGION = {
  id: 'string',
  title: 'string',
  box: {
    shape: { x: 'number', y: 'number', w: 'number', h: 'number' } satisfies ShapeOf<Region['box']>,
  },
  'detail?': 'string',
} satisfies ShapeOf<Region>

/** A reviewer's box as fractions of the image, with the PDF page when it is on one. */
export interface FragmentBox {
  x: number
  y: number
  w: number
  h: number
  page?: number
}

/**
 * The box in a region comment's FragmentSelector (`[page=N&]xywh=percent:x,y,w,h`), as fractions
 * rounded to 4 places; undefined when the value is not one or the box is not inside the image.
 */
export function fragmentBox(value: unknown): FragmentBox | undefined {
  const m = /^(?:page=([1-9][0-9]*)&)?xywh=percent:([0-9.]+),([0-9.]+),([0-9.]+),([0-9.]+)$/.exec(
    String(value),
  )
  if (!m) return undefined
  const [x, y, w, h] = m.slice(2).map((v) => +(Number(v) / 100).toFixed(4)) as [
    number,
    number,
    number,
    number,
  ]
  // The page rounds each percent to 2 places, so x + w may pass 100 by a hundredth.
  if (!(w > 0 && h > 0 && x + w <= 1.0002 && y + h <= 1.0002)) return undefined
  return { x, y, w, h, ...(m[1] ? { page: +m[1] } : {}) }
}

/** A box as the agent reads it: `x 0.1 y 0.2 w 0.3 h 0.4`, after the page when there is one. */
export const boxText = (b: FragmentBox): string =>
  `${b.page ? `page ${b.page} ` : ''}x ${b.x} y ${b.y} w ${b.w} h ${b.h}`

/** The comment node of a region. */
export const regionNode = (owner: string, region: Region): string => `${owner}.${region.id}`

/** The regions of a block or shot, or none when the field is missing or not a list of objects. */
export function regionsOf(v: unknown): Region[] {
  return Array.isArray(v) ? (v.filter(isObject) as unknown as Region[]) : []
}

/** Problems in one region list. Runs after the shape check, so every field has its type. */
export function checkRegions(regions: unknown, at: string): string[] {
  const errors: string[] = []
  const seen = new Set<string>()
  for (const [i, r] of regionsOf(regions).entries()) {
    const where = itemAt(at, 'regions', i, r)
    if (!REGION_ID.test(r.id))
      errors.push(`${where}: \`id\` "${r.id}" must be lower case letters, digits and dashes`)
    else if (seen.has(r.id)) errors.push(`${where}: region id "${r.id}" is listed twice`)
    seen.add(r.id)
    const { x, y, w, h } = r.box
    if (!(w > 0 && h > 0))
      errors.push(`${where}: \`box\` needs a width and a height above 0 (fractions of the image)`)
    // A small slack keeps 0.1 + 0.2 + 0.7 from failing on float error.
    else if (!(x >= 0 && y >= 0 && x + w <= 1 + 1e-9 && y + h <= 1 + 1e-9))
      errors.push(
        `${where}: \`box\` must lie inside the image: x, y >= 0 and x + w, y + h <= 1 (fractions, not pixels or percent)`,
      )
  }
  return errors
}

/** The node ids of a region list, each once. */
export function regionNodeIds(owner: string, regions: unknown): string[] {
  return [...new Set(regionsOf(regions).map((r) => regionNode(owner, r)))]
}

const pct = (v: number) => `${+(v * 100).toFixed(3)}%`

/** The boxes, drawn over the image: a layer to put beside the `<img>` inside a `position: relative` box. */
export function regionLayer(owner: string, regions: unknown): string {
  const list = regionsOf(regions)
  if (!list.length) return ''
  return `<span class="rg-layer">${list
    .map((r, i) => {
      const { x, y, w, h } = r.box
      return `<span class="rg" data-node="${escapeHtml(regionNode(owner, r))}" data-n="${i + 1}" data-title="${escapeHtml(r.title)}" role="button" aria-label="${escapeHtml(`Region ${i + 1}: ${r.title}`)}" style="left:${pct(x)};top:${pct(y)};width:${pct(w)};height:${pct(h)}"></span>`
    })
    .join('')}</span>`
}

/** The details-pane list of regions: one row per box, selectable like the box. */
export function regionRows(owner: string, regions: unknown): string {
  const list = regionsOf(regions)
  if (!list.length) return ''
  return `<section><h3 class="sub">Regions</h3><table class="rg-table">${list
    .map(
      (r, i) =>
        `<tr data-node="${escapeHtml(regionNode(owner, r))}"><th>${i + 1}</th><td><b>${escapeHtml(r.title)}</b>${prose(r.detail)}</td></tr>`,
    )
    .join('')}</table></section>`
}

/** Titles for the region nodes, and the section that lists each. */
export function regionTitles(
  owner: string,
  regions: unknown,
  section: string,
): { titles: Record<string, string>; within: Record<string, string> } {
  const list = regionsOf(regions)
  return {
    titles: Object.fromEntries(list.map((r) => [regionNode(owner, r), r.title])),
    within: Object.fromEntries(list.map((r) => [regionNode(owner, r), section])),
  }
}

/** The regions as markdown bullets. */
export function regionsMarkdown(owner: string, regions: unknown, pad = ''): string[] {
  return regionsOf(regions).map(
    (r, i) =>
      `${pad}${i + 1}. **${mdText(r.title)}** ${idMark(regionNode(owner, r))}${r.detail ? `: ${mdLine(r.detail)}` : ''}`,
  )
}

/** The page CSS: boxes faint at rest, labelled and strong on hover, focus or selection. */
export const REGION_CSS = `\
/* image regions: faint boxes over a figure; the label shows on hover, focus and selection */
.fig-stage { position: relative; display: block; width: fit-content; max-width: 100%; }
.rg-layer { position: absolute; inset: 0; pointer-events: none; }
.rg { position: absolute; box-sizing: border-box; pointer-events: auto; cursor: pointer; border: 1.5px solid var(--accent); box-shadow: 0 0 0 1px rgba(255,255,255,.85), 0 0 0 2px rgba(0,0,0,.45); border-radius: 3px; background: transparent; transition: background .12s, border-color .12s; }
.rg::after { content: attr(data-n) " · " attr(data-title); position: absolute; left: -1.5px; bottom: 100%; margin-bottom: 2px; max-width: 28ch; padding: 1px 6px; border-radius: 4px; background: var(--accent-fill); color: #fff; font: 600 11px/16px var(--sans); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; opacity: 0; pointer-events: none; transition: opacity .12s; }
.rg:hover, .rg:focus-visible, .rg.on { border-color: var(--accent); background: var(--accent-soft); outline: none; }
.rg:hover::after, .rg:focus-visible::after, .rg.on::after { opacity: 1; }
.rg:focus-visible { box-shadow: 0 0 0 1px #fff, 0 0 0 3px var(--accent), 0 0 0 4px rgba(0,0,0,.5); }
.rg-table th { width: 1.6em; color: var(--muted); font-weight: 600; text-transform: none; letter-spacing: 0; }
.rg-table td p { margin: 2px 0 0; }
.lightbox .fig-stage { width: max-content; max-width: none; }
`
