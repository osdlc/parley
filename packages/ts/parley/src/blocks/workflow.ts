/** A process as a flowchart: one node per step (rounded, diamond for a decision, stadium for start and end), edges with their conditions, the lane written in the node. Each step's summary, duration, artifacts and detail fold under the diagram. */
import type { BlockOut, Section } from '../lib/doc.ts'
import { escapeHtml, oneOf, prose } from '../lib/doc.ts'
import type { FlowEdgeOut, FlowNode } from '../lib/diagram.ts'
import { diagramBlock, flowchartSvg, mmIds, mmText } from '../lib/diagram.ts'
import { fence, idMark, indent, loc, mdLine, mdProse, mdText, parts } from '../lib/md-kit.ts'
import type { ShapeOf } from '../lib/guard.ts'
import { itemAt, listOf, NODE } from '../lib/guard.ts'
import { EDGE, edges } from './code-flow.ts'
import type { BlockBase, Lane, WorkflowBlock, WorkflowStep } from './types.ts'
import { defineBlock } from './define.ts'

export const KINDS = ['start', 'action', 'decision', 'wait', 'handoff', 'end'] as const

export const shape = {
  'trigger?': 'string',
  lanes: listOf({ ...NODE, title: 'string', 'detail?': 'string' } satisfies ShapeOf<Lane>),
  steps: listOf({
    ...NODE,
    title: 'string',
    lane: 'string',
    'kind?': 'string',
    summary: 'string',
    'detail?': 'string',
    'next?': listOf(EDGE),
    'duration?': 'string',
    'artifacts?': { list: 'string' },
    'warnings?': { list: 'string' },
  } satisfies ShapeOf<WorkflowStep>),
} satisfies ShapeOf<Omit<WorkflowBlock, keyof BlockBase>>

/** The step's kind as a chip; a kind `check` rejects is left out. */
function kindChip(kind: unknown): string {
  const k = oneOf(kind, KINDS, '')
  return k ? `<span class="chip kind-${k}">${k}</span> ` : ''
}

function shapeOf(kind?: string): FlowNode['shape'] {
  return kind === 'decision'
    ? 'diamond'
    : kind === 'start' || kind === 'end'
      ? 'stadium'
      : kind === 'wait'
        ? 'wait'
        : 'rect'
}

function graph(b: WorkflowBlock) {
  const laneTitle = new Map(b.lanes.map((l) => [l.id, l.title]))
  const nodes: FlowNode[] = b.steps.map((s, i) => ({
    id: s.id,
    n: i + 1,
    label: s.title,
    sub: laneTitle.get(s.lane) ?? s.lane,
    shape: shapeOf(s.kind),
  }))
  const out: FlowEdgeOut[] = []
  b.steps.forEach((s, i) => {
    const following = b.steps[i + 1]
    if (s.next?.length) for (const e of s.next) out.push({ from: s.id, to: e.to, label: e.when })
    else if (s.kind !== 'end' && following) out.push({ from: s.id, to: following.id })
  })
  return { nodes, edges: out }
}

function mermaid(b: WorkflowBlock, nodes: FlowNode[], out: FlowEdgeOut[]): string {
  const lines = ['flowchart TD']
  const mmId = mmIds('n')
  const laneId = mmIds('l')
  for (const n of nodes) {
    const t = mmText(`${n.n}. ${n.label}`)
    const open =
      n.shape === 'diamond'
        ? '{"'
        : n.shape === 'stadium'
          ? '(["'
          : n.shape === 'wait'
            ? '[["'
            : '["'
    const close =
      n.shape === 'diamond'
        ? '"}'
        : n.shape === 'stadium'
          ? '"])'
          : n.shape === 'wait'
            ? '"]]'
            : '"]'
    lines.push(`  ${mmId(n.id)}${open}${t}${close}`)
  }
  for (const e of out)
    lines.push(`  ${mmId(e.from)} ${e.label ? `-- ${mmText(e.label)} ` : ''}--> ${mmId(e.to)}`)
  const byLane = new Map<string, string[]>()
  for (const s of b.steps) byLane.set(s.lane, [...(byLane.get(s.lane) ?? []), mmId(s.id)])
  for (const l of b.lanes)
    if (byLane.get(l.id)?.length)
      lines.push(
        `  subgraph ${laneId(l.id)} [${mmText(l.title)}]`,
        `    ${byLane.get(l.id)!.join(' & ')}`,
        '  end',
      )
  return lines.join('\n')
}

export function render(b: WorkflowBlock): BlockOut {
  const laneIndex = new Map(b.lanes.map((l, i) => [l.id, i % 6]))
  const laneTitle = new Map(b.lanes.map((l) => [l.id, l.title]))
  const number = new Map(b.steps.map((s, i) => [s.id, i + 1]))
  const titles = new Map(b.steps.map((s) => [s.id, s.title]))
  const laneChip = (id: string) =>
    `<span class="chip lane-${laneIndex.get(id) ?? 0}">${escapeHtml(laneTitle.get(id) ?? id)}</span>`
  const legend = `<div class="legend lanes">${b.lanes.map((l) => `<span class="chip lane-${laneIndex.get(l.id)}" data-node="${escapeHtml(l.id)}" title="${escapeHtml(l.detail ?? '')}">${escapeHtml(l.title)}</span>`).join('')}</div>`
  const g = graph(b)
  const left = `<div class="workflow">${b.trigger ? `<div class="trace-input"><span class="eyebrow">Trigger</span> ${escapeHtml(b.trigger)}</div>` : ''}${legend}${diagramBlock(flowchartSvg(g.nodes, g.edges, b.title ? `Flow diagram: ${b.title}` : undefined), mermaid(b, g.nodes, g.edges), b.id)}</div>`
  const sections: Section[] = [
    ...b.steps.map((s, i) => ({
      id: s.id,
      n: i + 1,
      title: s.title,
      summary: s.summary,
      source: s.source,
      html: `<h2>${i + 1}. ${escapeHtml(s.title)}</h2><div class="kicker">${laneChip(s.lane)} ${kindChip(s.kind)}${s.duration ? `<span class="dur">${escapeHtml(s.duration)}</span> ` : ''}${escapeHtml(s.summary)}</div>${prose(s.detail)}${s.artifacts?.length ? `<section><h3 class="sub">Produces</h3><p>${s.artifacts.map((a) => `<code>${escapeHtml(a)}</code>`).join(', ')}</p></section>` : ''}${edges(s, number, titles)}${s.warnings?.map((w) => `<div class="warn">${escapeHtml(w)}</div>`).join('') ?? ''}`,
    })),
    ...b.lanes.map((l) => ({
      id: l.id,
      title: l.title,
      source: l.source,
      html: `<h2>${escapeHtml(l.title)}</h2>${prose(l.detail)}<p class="muted">Steps: ${
        b.steps
          .filter((s) => s.lane === l.id)
          .map(
            (s) =>
              `<a href="#" data-select="${escapeHtml(s.id)}">${number.get(s.id)}. ${escapeHtml(s.title)}</a>`,
          )
          .join(', ') || 'none'
      }</p>`,
    })),
  ]
  return { left, sections }
}

export function check(b: WorkflowBlock, at: string): string[] {
  const errors: string[] = []
  if (!b.lanes.length) errors.push(`${at}: needs at least one lane`)
  if (b.steps.length < 2) errors.push(`${at}: needs at least two steps`)
  const lanes = new Set(b.lanes.map((l) => l.id))
  const ids = new Set(b.steps.map((s) => s.id))
  b.steps.forEach((s, i) => {
    const where = itemAt(at, 'steps', i, s)
    if (!lanes.has(s.lane)) errors.push(`${where}: \`lane\` "${s.lane}" is not a lane id`)
    if (s.kind && !KINDS.includes(s.kind))
      errors.push(`${where}: \`kind\` must be one of ${KINDS.join(', ')}`)
    if (s.kind === 'decision' && (s.next?.length ?? 0) < 2)
      errors.push(`${where}: a decision names at least two steps in \`next\``)
    for (const e of s.next ?? [])
      if (!ids.has(e.to)) errors.push(`${where}: \`next\` "${e.to}" is not a step id`)
  })
  return errors
}

/** The process as a mermaid `flowchart TD`, lanes as subgraphs. */
export function mermaidSource(b: WorkflowBlock): string {
  const g = graph(b)
  return mermaid(b, g.nodes, g.edges)
}

export function markdown(b: WorkflowBlock): string {
  const laneTitle = new Map(b.lanes.map((l) => [l.id, l.title]))
  const number = new Map(b.steps.map((s, i) => [s.id, i + 1]))
  const titles = new Map(b.steps.map((s) => [s.id, s.title]))
  const lanes = b.lanes
    .map(
      (l) => `- **${mdText(l.title)}**${l.detail ? ` — ${mdLine(l.detail)}` : ''} ${idMark(l.id)}`,
    )
    .join('\n')
  const steps = b.steps.map((s, i) => {
    const head = `${i + 1}. **${mdText(s.title)}** · ${mdText(laneTitle.get(s.lane) ?? s.lane)}${s.kind ? ` · ${mdText(s.kind)}` : ''}${s.duration ? ` · ${mdText(s.duration)}` : ''}${s.source ? ` ${loc(s.source)}` : ''} — ${mdText(s.summary)} ${idMark(s.id)}`
    const next = (s.next ?? [])
      .map(
        (e) =>
          `${e.when ? `${mdText(e.when)} ` : ''}→ ${number.get(e.to) ?? '?'}. ${mdText(titles.get(e.to) ?? e.to)}`,
      )
      .join('; ')
    const body = parts(
      s.detail ? mdProse(s.detail) : '',
      s.artifacts?.length ? `Produces: ${s.artifacts.map(mdText).join(', ')}` : '',
      next,
      ...(s.warnings ?? []).map((w) => `⚠ ${mdText(w)}`),
    )
    return parts(head, body ? indent(body) : '')
  })
  return parts(
    b.trigger ? `Trigger: ${mdText(b.trigger)}` : '',
    fence(mermaidSource(b), 'mermaid'),
    lanes,
    steps.join('\n'),
  )
}

export default defineBlock<WorkflowBlock>({
  type: 'workflow',
  category: 'logic',
  tags: ['diagram', 'process', 'svg', 'ci'],
  summary: 'A process as a flowchart with lanes.',
  example: {
    id: 'review',
    type: 'workflow',
    lanes: [
      {
        id: 'author',
        title: 'Author',
      },
    ],
    steps: [
      {
        id: 'open',
        title: 'Open a PR',
        lane: 'author',
        kind: 'start',
        summary: 'Push a branch.',
      },
      {
        id: 'merge',
        title: 'Merge',
        lane: 'author',
        kind: 'end',
        summary: 'Merge when green.',
      },
    ],
  },
  shape,
  render,
  check,
  markdown,
})
