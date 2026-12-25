/**
 * One audit finding: a reference, a summary, a severity and a status, with the problem, the fix,
 * the files it touches and the evidence (images, videos, frame sequences). The finding is the node
 * `<block id>`, each evidence `<block id>.<evidence id>`, each frame or region of an evidence one
 * level further. When a document holds two or more findings, the first one draws a summary and
 * any filter chips for all of them.
 */
import type { BlockOut } from '../lib/doc.ts'
import { encodePath, escapeHtml, prose } from '../lib/doc.ts'
import type { ShapeOf } from '../lib/guard.ts'
import { isObject, itemAt, listOf, NODE } from '../lib/guard.ts'
import { codeSpan, idMark, items, mdProse, mdText, parts } from '../lib/md-kit.ts'
import { mediaLink, safePath, VIDEO } from '../lib/media.ts'
import { linkHtml } from '../lib/prose-kit.ts'
import {
  checkRegions,
  REGION,
  regionNodeIds,
  regionRows,
  regionsMarkdown,
  regionTitles,
} from '../lib/regions.ts'
import type { RenderContext } from './define.ts'
import { defineBlock } from './define.ts'
import {
  checkFrames,
  css as stepsCss,
  FRAME_ID,
  frameNodeIds,
  frameRows,
  framesMarkdown,
  frameTitles,
  mediaFigure,
  shape as stepsShape,
  stepsHtml,
  subSection,
} from './steps.ts'
import type { BlockBase, FindingBlock, FindingEvidence, FindingSeverity } from './types.ts'

export const SEVERITIES = ['blocker', 'should', 'nice'] as const
export const STATUSES = ['open', 'fixed', 'wontfix'] as const

export const shape = {
  ref: 'string',
  summary: 'string',
  severity: 'string',
  'status?': 'string',
  'area?': 'string',
  'problem?': 'string',
  'fix?': 'string',
  'refs?': { list: 'string' },
  'evidence?': listOf({
    ...NODE,
    'src?': 'string',
    'alt?': 'string',
    'caption?': 'string',
    'regions?': listOf(REGION),
    'frames?': stepsShape.frames,
  } satisfies ShapeOf<FindingEvidence>),
} satisfies ShapeOf<Omit<FindingBlock, keyof BlockBase>>

/** The chip tones the page already styles (`tone-bad`, `tone-warn`, ...): how loud each word reads. */
const SEVERITY_TONE: Record<FindingSeverity, string> = {
  blocker: 'bad',
  should: 'warn',
  nice: 'skip',
}
const STATUS_TONE = { open: 'skip', fixed: 'ok', wontfix: 'skip' } as const

const evidence = (b: FindingBlock): FindingEvidence[] =>
  Array.isArray(b.evidence) ? b.evidence.filter(isObject) : []
const status = (b: FindingBlock) => b.status ?? 'open'
const node = (b: FindingBlock, e: FindingEvidence) => `${b.id}.${e.id}`
const nameOf = (e: FindingEvidence) => e.caption ?? e.alt ?? e.id
const heading = (b: FindingBlock) => `${b.ref} — ${b.summary}`

/** `path` or `path:12` as a repo path and a line. */
function parseRef(ref: string): { path: string; line?: number } | undefined {
  const m = /^([^:]+)(?::([1-9][0-9]*))?$/.exec(ref)
  return m && safePath(m[1]) ? { path: m[1], ...(m[2] ? { line: Number(m[2]) } : {}) } : undefined
}

function refLink(ref: string): string {
  const r = parseRef(ref)
  const code = `<code>${escapeHtml(ref)}</code>`
  return r
    ? linkHtml(code, `${escapeHtml(encodePath(r.path))}${r.line ? `#L${r.line}` : ''}`)
    : code
}

const findingLists = new WeakMap<object, FindingBlock[]>()

/** The document's finding blocks, in order; none when the block is drawn on its own. Found once per document. */
function findingsOf(ctx?: RenderContext): FindingBlock[] {
  const doc = ctx?.doc as { blocks?: unknown } | undefined
  if (!doc) return []
  let list = findingLists.get(doc)
  if (!list) {
    list = (Array.isArray(doc.blocks) ? doc.blocks : []).filter(
      (x): x is FindingBlock => isObject(x) && x.type === 'finding',
    )
    findingLists.set(doc, list)
  }
  return list
}

const chip = (tone: string, text: string) =>
  `<span class="chip tone-${tone}">${escapeHtml(text)}</span>`

/** Counts by severity and status, then one chip row per filter group; the page script unhides the chips. */
function barHtml(all: FindingBlock[]): string {
  const count = (pick: (b: FindingBlock) => string | undefined) => {
    const n = new Map<string, number>()
    for (const b of all) {
      const k = pick(b)
      if (k) n.set(k, (n.get(k) ?? 0) + 1)
    }
    return n
  }
  const sev = count((b) => b.severity)
  const sta = count(status)
  const area = count((b) => b.area)
  const inOrder = <T extends string>(order: readonly T[], m: Map<string, number>) =>
    order.filter((w) => m.has(w))
  // A group with one value has nothing to filter by.
  const group = (k: string, label: string, words: string[]) =>
    words.length < 2
      ? ''
      : `<span class="find-group"><span class="find-k">${label}</span>${words.map((w) => `<button type="button" class="find-chip" data-k="${k}" data-v="${escapeHtml(w)}" aria-pressed="false">${escapeHtml(w)}</button>`).join('')}</span>`
  const sum = [
    ...inOrder(SEVERITIES, sev).map((s) => chip(SEVERITY_TONE[s], `${sev.get(s)} ${s}`)),
    ...inOrder(STATUSES, sta).map((s) => chip(STATUS_TONE[s], `${sta.get(s)} ${s}`)),
  ]
  const chips =
    group('sev', 'Severity', inOrder(SEVERITIES, sev)) +
    group('status', 'Status', inOrder(STATUSES, sta)) +
    group('area', 'Area', [...area.keys()])
  return `<div class="finds-bar"><div class="finds-sum">${all.length} findings ${sum.join(' ')}</div>${chips ? `<div class="finds-chips" hidden>${chips}</div>` : ''}</div>`
}

function evidenceHtml(b: FindingBlock, e: FindingEvidence): string {
  const id = node(b, e)
  if (e.frames) return stepsHtml(id, e.frames, e.caption)
  return mediaFigure(id, {
    src: e.src ?? '',
    alt: e.alt ?? '',
    caption: e.caption,
    regions: e.regions,
  })
}

export function render(b: FindingBlock, ctx?: RenderContext): BlockOut {
  const all = findingsOf(ctx)
  const bar = all.length >= 2 && all[0] === b ? barHtml(all) : ''
  const area = b.area ? ` data-area="${escapeHtml(b.area)}"` : ''
  const meta = [b.area ? `<span>${escapeHtml(b.area)}</span>` : '', ...(b.refs ?? []).map(refLink)]
  const ev = evidence(b)
  const title = b.title ?? heading(b)
  const body =
    (b.problem ? `<div class="find-k">Problem</div>${prose(b.problem)}` : '') +
    (b.fix ? `<div class="find-k">Fix</div>${prose(b.fix)}` : '')
  const head = `${chip(SEVERITY_TONE[b.severity], b.severity)} ${chip(STATUS_TONE[status(b)], status(b))} <b class="find-ref">${escapeHtml(b.ref)}</b> <span class="find-sum">${escapeHtml(b.summary)}</span>`
  const metaHtml = meta.some(Boolean) ? `<div class="find-meta">${meta.join('')}</div>` : ''
  const evHtml = ev.length
    ? `<div class="find-ev">${ev.map((e) => evidenceHtml(b, e)).join('')}</div>`
    : ''
  const left = `${bar}<div class="finding" data-node="${escapeHtml(b.id)}" data-sev="${escapeHtml(b.severity)}" data-status="${escapeHtml(status(b))}"${area}><div class="find-head">${head}</div>${metaHtml}${body}${evHtml}</div>`
  const titles: Record<string, string> = {}
  const within: Record<string, string> = {}
  const rows = ev
    .map((e) => {
      const id = node(b, e)
      titles[id] = nameOf(e)
      within[id] = b.id
      const inner = e.frames ? frameRows(id, e.frames) : regionRows(id, e.regions)
      const t = e.frames ? frameTitles(id, e.frames, b.id) : regionTitles(id, e.regions, b.id)
      Object.assign(titles, t.titles)
      Object.assign(within, t.within)
      return subSection(id, nameOf(e), inner)
    })
    .join('')
  return {
    left,
    sections: [
      {
        id: b.id,
        title,
        html: rows ? `<h2>${escapeHtml(title)}</h2>${rows}` : '',
        source: b.source,
      },
    ],
    titles,
    within,
  }
}

function checkEvidence(e: FindingEvidence, where: string): string[] {
  const errors: string[] = []
  if (!FRAME_ID.test(e.id))
    errors.push(`${where}: \`id\` "${e.id}" must be lower case letters, digits and dashes`)
  if ((e.src !== undefined) === (e.frames !== undefined)) {
    errors.push(`${where}: give \`src\` (an image or a video) or \`frames\`, one of the two`)
    return errors
  }
  if (e.frames) {
    if (e.regions !== undefined)
      errors.push(`${where}: \`regions\` go on a frame, not on evidence that holds frames`)
    return [...errors, ...checkFrames(e.frames, where)]
  }
  if (!safePath(e.src))
    errors.push(
      `${where}: \`src\` must be x/<file> beside the document or a path from the repository root`,
    )
  else if (e.regions !== undefined && VIDEO.test(e.src))
    errors.push(`${where}: \`regions\` cannot mark a video`)
  if (!e.alt) errors.push(`${where}: \`alt\` is required with \`src\``)
  return [...errors, ...checkRegions(e.regions, where)]
}

export function check(b: FindingBlock, at: string, ctx?: RenderContext): string[] {
  const errors: string[] = []
  if (!SEVERITIES.includes(b.severity))
    errors.push(`${at}: \`severity\` must be blocker, should or nice`)
  if (b.status !== undefined && !STATUSES.includes(b.status))
    errors.push(`${at}: \`status\` must be open, fixed or wontfix`)
  // A ref is how a reviewer names a finding, so a repeat is an error; the later block reports it.
  const first = findingsOf(ctx).find((f) => f.ref === b.ref)
  if (first && first !== b)
    errors.push(`${at}: \`ref\` "${b.ref}" is already used by an earlier finding`)
  for (const [i, r] of (b.refs ?? []).entries())
    if (!parseRef(r))
      errors.push(
        `${at}.refs[${i}]: "${r}" must be a repository path with an optional :line, such as src/a.ts:12`,
      )
  const seen = new Set<string>()
  for (const [i, e] of evidence(b).entries()) {
    const where = itemAt(at, 'evidence', i, e)
    if (seen.has(e.id)) errors.push(`${where}: evidence id "${e.id}" is listed twice`)
    seen.add(e.id)
    errors.push(...checkEvidence(e, where))
  }
  return errors
}

export function nodeIds(b: FindingBlock): string[] {
  return evidence(b).flatMap((e) => [
    node(b, e),
    ...(e.frames ? frameNodeIds(node(b, e), e.frames) : regionNodeIds(node(b, e), e.regions)),
  ])
}

function evidenceMarkdown(b: FindingBlock, e: FindingEvidence): string {
  const id = node(b, e)
  if (e.frames) return parts(`**${mdText(nameOf(e))}** ${idMark(id)}`, framesMarkdown(id, e.frames))
  const link = mediaLink(e.src ?? '', e.alt ?? '')
  return parts(
    `${link} ${idMark(id)}`,
    e.caption ? mdText(e.caption) : '',
    regionsMarkdown(id, e.regions).join('\n'),
  )
}

export function markdown(b: FindingBlock): string {
  const meta = [`**${b.severity}**`, status(b), ...(b.area ? [mdText(b.area)] : [])].join(' · ')
  return parts(
    meta,
    b.problem ? `**Problem:**\n\n${mdProse(b.problem)}` : '',
    b.fix ? `**Fix:**\n\n${mdProse(b.fix)}` : '',
    b.refs?.length ? items(b.refs.map(codeSpan)) : '',
    ...evidence(b).map((e) => evidenceMarkdown(b, e)),
  )
}

const FINDING_CSS = `\
.finding{display:grid;gap:8px;padding:12px 14px;border:1px solid var(--line);border-radius:var(--radius);background:var(--pane)}
.finding.on{border-color:var(--accent)}
.find-head{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 8px}
.find-ref{font-variant-numeric:tabular-nums}
.find-sum{font-weight:600}
.find-meta{display:flex;flex-wrap:wrap;gap:2px 12px;font-size:12.5px;color:var(--muted)}
.find-k{font:600 11px/1 var(--sans);text-transform:uppercase;letter-spacing:.04em;color:var(--muted)}
.finding p{margin:0 0 6px}
.find-ev{display:grid;gap:10px}
.find-ev figure{margin:0}
.finds-bar{display:grid;gap:8px;margin-bottom:12px}
.finds-sum{display:flex;flex-wrap:wrap;align-items:center;gap:6px;font-size:12.5px;color:var(--muted)}
.finds-chips{display:flex;flex-wrap:wrap;gap:6px 14px}
.finds-chips[hidden]{display:none}
.find-group{display:inline-flex;flex-wrap:wrap;align-items:center;gap:5px}
.find-chip{padding:2px 10px;border:1px solid var(--line-strong);border-radius:999px;background:var(--pane);color:var(--muted);font-size:12px;cursor:pointer}
.find-chip[aria-pressed=true]{background:var(--fg);color:var(--pane);border-color:var(--fg)}
@media screen{.fhide{display:none}}
`

export default defineBlock<FindingBlock>({
  type: 'finding',
  category: 'changes',
  tags: ['review', 'audit', 'ui'],
  summary: 'One audit finding: severity, status, problem, fix, files and evidence.',
  example: {
    id: 'ux-12',
    type: 'finding',
    ref: 'UX-12',
    summary: 'The Pay button sits under the fold on a 13-inch screen',
    severity: 'should',
    area: 'Checkout',
    problem: 'The form is taller than the window, so the button is out of sight until you scroll.',
    fix: 'Pin the button to the bottom of the window.',
    refs: ['src/checkout/PayForm.vue:88'],
    evidence: [
      { id: 'cart', src: 'x/cart.png', alt: 'The cart with the Pay button below the window edge' },
    ],
  },
  shape,
  render,
  check,
  markdown,
  heading,
  nodeIds,
  // The steps styles carry the video figure and the frame list this block reuses.
  css: (b) => FINDING_CSS + (evidence(b).length ? stepsCss : ''),
})
