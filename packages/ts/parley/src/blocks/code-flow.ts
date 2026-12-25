/** One path through code as a sequence diagram: participants are the symbols or files the steps run in, messages are the steps in order. Each step's lines, detail and warnings fold under the diagram. */
import type { BlockOut } from '../lib/doc.ts'
import { escapeHtml, oneOf, prose } from '../lib/doc.ts'
import type { SeqMessage, SeqParticipant } from '../lib/diagram.ts'
import { diagramBlock, mmText, sequenceSvg } from '../lib/diagram.ts'
import {
  codeSpan,
  fence,
  idMark,
  indent,
  items,
  loc,
  mdProse,
  mdText,
  parts,
} from '../lib/md-kit.ts'
import { tint } from './annotated-text.ts'
import type { ShapeOf } from '../lib/guard.ts'
import { itemAt, listOf, NODE } from '../lib/guard.ts'
import type { BlockBase, CodeFlowBlock, FlowEdge, FlowStep } from './types.ts'
import { defineBlock } from './define.ts'

export const KINDS = ['call', 'branch', 'loop', 'await', 'return', 'emit', 'error'] as const

export const EDGE = { to: 'string', 'when?': 'string' } satisfies ShapeOf<FlowEdge>

export const shape = {
  'language?': 'string',
  'entry?': 'string',
  steps: listOf({
    ...NODE,
    title: 'string',
    'symbol?': 'string',
    'kind?': 'string',
    'depth?': 'number',
    'code?': 'string',
    summary: 'string',
    'detail?': 'string',
    'next?': listOf(EDGE),
    'warnings?': { list: 'string' },
  } satisfies ShapeOf<FlowStep>),
} satisfies ShapeOf<Omit<CodeFlowBlock, keyof BlockBase>>

/** The step's kind as a chip; a kind `check` rejects is left out. */
function kindChip(kind: unknown): string {
  const k = oneOf(kind, KINDS, '')
  return k ? `<span class="chip kind-${k}">${k}</span> ` : ''
}

/** The participant a step runs in: its symbol, else its source file, else the block. */
function participantOf(s: FlowStep, fallback: string): string {
  const src = Array.isArray(s.source) ? s.source[0] : s.source
  return s.symbol ?? src?.uri.split('/').pop() ?? fallback
}

export function edges(
  step: { next?: FlowEdge[] },
  number: Map<string, number>,
  titles: Map<string, string>,
): string {
  if (!step.next?.length) return ''
  return `<div class="edges">${step.next
    .map(
      (e) =>
        `<a href="#" class="edge" data-select="${escapeHtml(e.to)}">${e.when ? `<span class="when">${escapeHtml(e.when)}</span> ` : ''}→ <span class="badge">${number.get(e.to) ?? '?'}</span> ${escapeHtml(titles.get(e.to) ?? e.to)}</a>`,
    )
    .join('')}</div>`
}

function build(b: CodeFlowBlock): { participants: SeqParticipant[]; messages: SeqMessage[] } {
  const caller = b.entry
    ? { id: '__entry', label: b.entry.length > 28 ? 'caller' : b.entry }
    : { id: '__entry', label: 'caller' }
  const participants: SeqParticipant[] = [caller]
  const seen = new Map<string, string>([[caller.id, caller.id]])
  const pid = (label: string) => {
    if (!seen.has(label)) {
      const id = `p${participants.length}`
      seen.set(label, id)
      participants.push({ id, label })
    }
    return seen.get(label)!
  }
  const number = new Map(b.steps.map((s, i) => [s.id, i + 1]))
  // The participant active at each depth, so a return goes back to whoever called.
  const stack: string[] = [caller.id]
  const messages: SeqMessage[] = b.steps.map((s, i) => {
    const me = pid(participantOf(s, b.title ?? b.id))
    // A depth `check` rejects counts as 0; NaN would break the call stack below.
    const depth = Number.isInteger(s.depth) ? Math.max(0, s.depth!) : 0
    stack.length = Math.min(stack.length, depth + 1)
    const from = stack[stack.length - 1] ?? caller.id
    stack[depth + 1] = me
    const kind = (s.kind && KINDS.includes(s.kind) ? s.kind : 'call') as SeqMessage['kind']
    const note = s.next
      ?.map((e) => `${e.when ? e.when + ' → ' : '→ '}${number.get(e.to) ?? '?'}`)
      .join(', ')
    if (kind === 'return')
      return {
        id: s.id,
        n: i + 1,
        from: me,
        to: stack[depth] ?? caller.id,
        label: s.title,
        kind,
        note,
      }
    return { id: s.id, n: i + 1, from, to: me, label: s.title, kind, note }
  })
  return { participants, messages }
}

function mermaid(participants: SeqParticipant[], messages: SeqMessage[]): string {
  const name = new Map(participants.map((p, i) => [p.id, `p${i}`]))
  const lines = [
    'sequenceDiagram',
    ...participants.map((p) => `  participant ${name.get(p.id)} as ${mmText(p.label)}`),
  ]
  for (const m of messages) {
    const a = name.get(m.from)
    const z = name.get(m.to)
    const txt = mmText(`${m.n}. ${m.label}${m.note ? ' (' + m.note + ')' : ''}`)
    if (m.kind === 'branch') lines.push(`  Note over ${z}: alt ${txt}`)
    else if (m.kind === 'return') lines.push(`  ${a}-->>${z}: ${txt}`)
    else if (m.kind === 'emit') lines.push(`  ${a}-)${z}: ${txt}`)
    else if (m.kind === 'error') lines.push(`  ${a}--x${z}: ${txt}`)
    else lines.push(`  ${a}->>${z}: ${txt}`)
  }
  return lines.join('\n')
}

export function render(b: CodeFlowBlock): BlockOut {
  const { participants, messages } = build(b)
  const number = new Map(b.steps.map((s, i) => [s.id, i + 1]))
  const titles = new Map(b.steps.map((s) => [s.id, s.title]))
  const code = (s?: string) =>
    s ? `<pre class="code">${tint(escapeHtml(s), b.language)}</pre>` : ''
  const left = `<div class="flow">${b.entry ? `<div class="trace-input"><span class="eyebrow">Entry</span> ${escapeHtml(b.entry)}</div>` : ''}${diagramBlock(sequenceSvg(participants, messages, b.title ? `Sequence diagram: ${b.title}` : undefined), mermaid(participants, messages), b.id)}</div>`
  const sections = b.steps.map((s, i) => ({
    id: s.id,
    n: i + 1,
    title: s.title,
    summary: s.summary,
    source: s.source,
    html: `<h2>${i + 1}. ${escapeHtml(s.title)}</h2><div class="kicker">${kindChip(s.kind)}${s.symbol ? `<code>${escapeHtml(s.symbol)}</code> · ` : ''}${escapeHtml(s.summary)}</div>${code(s.code)}${prose(s.detail)}${edges(s, number, titles)}${s.warnings?.map((w) => `<div class="warn">${escapeHtml(w)}</div>`).join('') ?? ''}`,
  }))
  return { left, sections }
}

export function check(b: CodeFlowBlock, at: string): string[] {
  const errors: string[] = []
  if (b.steps.length < 2) errors.push(`${at}: needs at least two steps`)
  const ids = new Set(b.steps.map((s) => s.id))
  b.steps.forEach((s, i) => {
    const where = itemAt(at, 'steps', i, s)
    if (s.kind && !KINDS.includes(s.kind))
      errors.push(`${where}: \`kind\` must be one of ${KINDS.join(', ')}`)
    if (s.depth != null && (!Number.isInteger(s.depth) || s.depth < 0))
      errors.push(`${where}: \`depth\` must be a whole number`)
    if (s.code && !s.source)
      errors.push(`${where}: \`code\` without \`source\`; say where the lines live`)
    if (!s.symbol && !s.source)
      errors.push(`${where}: needs a \`symbol\` or a \`source\` so the diagram knows where it runs`)
    for (const e of s.next ?? [])
      if (!ids.has(e.to)) errors.push(`${where}: \`next\` "${e.to}" is not a step id`)
  })
  return errors
}

/** The flow as a mermaid `sequenceDiagram`. */
export function mermaidSource(b: CodeFlowBlock): string {
  const { participants, messages } = build(b)
  return mermaid(participants, messages)
}

function nextText(
  step: { next?: FlowEdge[] },
  number: Map<string, number>,
  titles: Map<string, string>,
): string {
  return (step.next ?? [])
    .map(
      (e) =>
        `${e.when ? `${mdText(e.when)} ` : ''}→ ${number.get(e.to) ?? '?'}. ${mdText(titles.get(e.to) ?? e.to)}`,
    )
    .join('; ')
}

export function markdown(b: CodeFlowBlock): string {
  const number = new Map(b.steps.map((s, i) => [s.id, i + 1]))
  const titles = new Map(b.steps.map((s) => [s.id, s.title]))
  const steps = b.steps.map((s, i) => {
    const head = `${i + 1}. **${mdText(s.title)}**${s.kind ? ` · ${mdText(s.kind)}` : ''}${s.symbol ? ` · ${codeSpan(s.symbol)}` : ''}${s.source ? ` ${loc(s.source)}` : ''} — ${mdText(s.summary)} ${idMark(s.id)}`
    const body = parts(
      fence(s.code, b.language ?? ''),
      s.detail ? mdProse(s.detail) : '',
      nextText(s, number, titles),
      ...(s.warnings ?? []).map((w) => `⚠ ${mdText(w)}`),
    )
    return parts(head, body ? indent(body) : '')
  })
  return parts(
    b.entry ? `Entry: ${mdText(b.entry)}` : '',
    fence(mermaidSource(b), 'mermaid'),
    items(steps),
  )
}

export default defineBlock<CodeFlowBlock>({
  type: 'code-flow',
  category: 'logic',
  tags: ['diagram', 'code', 'svg'],
  summary: 'One path through code as a sequence diagram.',
  example: {
    id: 'ship',
    type: 'code-flow',
    steps: [
      {
        id: 'handler',
        title: 'Handle the request',
        symbol: 'shipOrder',
        summary: 'Reads the order id.',
      },
      {
        id: 'save',
        title: 'Save the order',
        symbol: 'OrderRepo.save',
        kind: 'call',
        summary: 'Writes the new status.',
      },
    ],
  },
  shape,
  render,
  check,
  markdown,
})
