/** Ordered operations as rows on the left, grouped by phase; one section per operation. */
import type { BlockOut } from '../lib/doc.ts'
import { escapeHtml, moreSlot, oneOf, prose } from '../lib/doc.ts'
import { tint } from './annotated-text.ts'
import type { ShapeOf } from '../lib/guard.ts'
import { itemAt, listOf, NODE } from '../lib/guard.ts'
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
import type { BlockBase, Operation, OperationsBlock, Phase } from './types.ts'
import { defineBlock } from './define.ts'

export const RISKS = ['low', 'medium', 'high'] as const

const OPERATION = {
  ...NODE,
  kind: 'string',
  'target?': 'string',
  title: 'string',
  'code?': 'string',
  'before?': 'string',
  'after?': 'string',
  detail: 'string',
  risk: 'string',
  'locks?': 'string',
  reversible: 'boolean',
  'rollback?': 'string',
  'warnings?': { list: 'string' },
} satisfies ShapeOf<Operation>

export const shape = {
  'language?': 'string',
  operations: listOf(OPERATION),
  'phases?': listOf({
    ...NODE,
    title: 'string',
    'detail?': 'string',
    ops: { list: 'string' },
  } satisfies ShapeOf<Phase>),
} satisfies ShapeOf<Omit<OperationsBlock, keyof BlockBase>>

function opHtml(op: Operation, n: number, language?: string): string {
  const code = (s: string) => `<pre class="code">${tint(escapeHtml(s), language)}</pre>`
  return `<h2>${n}. ${escapeHtml(op.title)}</h2>
<div class="kicker"><span class="chips"><span class="chip kind-op">${escapeHtml(op.kind)}</span><span class="chip ${oneOf(op.risk, RISKS, '')}">${escapeHtml(op.risk)} risk</span><span class="chip">${op.reversible ? 'reversible' : 'not reversible'}</span></span>${op.target ? ` · <code>${escapeHtml(op.target)}</code>` : ''}</div>
${prose(op.detail)}
${op.code ? `<section><h3 class="sub">Code</h3>${code(op.code)}</section>` : ''}
${op.before || op.after ? `<section><div class="diff"><div><h3 class="sub">Before</h3>${code(op.before ?? '—')}</div><div><h3 class="sub">After</h3>${code(op.after ?? '—')}</div></div></section>` : ''}
${op.locks ? `<section><h3 class="sub">Locks</h3><p>${escapeHtml(op.locks)}</p></section>` : ''}
${op.rollback ? `<section><h3 class="sub">Rollback</h3>${code(op.rollback)}</section>` : ''}
${op.warnings?.map((w) => `<div class="warn">${escapeHtml(w)}</div>`).join('') ?? ''}`
}

export function render(b: OperationsBlock): BlockOut {
  const byId = new Map(b.operations.map((op) => [op.id, op]))
  const number = new Map(b.operations.map((op, i) => [op.id, i + 1]))
  const phases = b.phases ?? [
    { id: `${b.id}-all`, title: 'Operations', ops: b.operations.map((o) => o.id) },
  ]
  const row = (op: Operation) =>
    `<li class="row" data-node="${escapeHtml(op.id)}"><span class="badge">${number.get(op.id)}</span><div><div class="title">${escapeHtml(op.title)}</div><div class="sub"><span class="chips"><span class="chip">${escapeHtml(op.kind)}</span><span class="chip ${oneOf(op.risk, RISKS, '')}">${escapeHtml(op.risk)}</span></span>${op.target ? ` <code>${escapeHtml(op.target)}</code>` : ''}</div>${moreSlot(op.id)}</div></li>`
  const left = phases
    .map(
      (p) =>
        `<div class="group"><h2>${escapeHtml(p.title)}</h2>${prose(p.detail)}<ol class="rows">${p.ops
          .map((id) => byId.get(id))
          .filter((o): o is Operation => !!o)
          .map(row)
          .join('')}</ol></div>`,
    )
    .join('')
  // With phases, the contents tree nests each operation under its phase.
  const phaseOf = new Map(
    (b.phases ?? []).flatMap((p) => p.ops.map((id) => [id, p.title] as const)),
  )
  const sections = b.operations.map((op, i) => ({
    id: op.id,
    n: i + 1,
    title: op.title,
    group: phaseOf.get(op.id),
    html: opHtml(op, i + 1, b.language),
    source: op.source,
  }))
  return { left, sections }
}

export function check(b: OperationsBlock, at: string): string[] {
  const errors: string[] = []
  if (!b.operations.length) errors.push(`${at}: needs at least one operation`)
  const ops = new Map<string, string>()
  b.operations.forEach((op, i) => {
    const where = itemAt(at, 'operations', i, op)
    ops.set(op.id, where)
    if (!oneOf(op.risk, RISKS, undefined))
      errors.push(`${where}: \`risk\` must be low, medium or high`)
    if (op.reversible === false && !op.rollback)
      errors.push(`${where}: not reversible, so say in \`rollback\` what undoing it would take`)
  })
  const placed = new Set<string>()
  ;(b.phases ?? []).forEach((ph, i) => {
    for (const id of ph.ops) {
      if (!ops.has(id))
        errors.push(
          `${itemAt(at, 'phases', i, ph)}: \`ops\` names "${id}", which is not an operation id`,
        )
      placed.add(id)
    }
  })
  if (b.phases)
    for (const [id, where] of ops)
      if (!placed.has(id)) errors.push(`${where}: is in no phase's \`ops\``)
  return errors
}

export function nodeIds(b: OperationsBlock): string[] {
  return (b.phases ?? []).map((p) => p.id)
}

function opMarkdown(op: Operation, n: number, language?: string): string {
  const head = `${n}. **${mdText(op.title)}** · ${mdText(op.kind)}${op.target ? ` ${mdText(op.target)}` : ''} · risk ${mdText(op.risk)}${op.reversible ? '' : ' · irreversible'}${op.source ? ` ${loc(op.source)}` : ''} ${idMark(op.id)}`
  const body = parts(
    fence(op.code, language ?? ''),
    mdProse(op.detail),
    op.locks ? `Locks: ${mdText(op.locks)}` : '',
    op.rollback ? `Rollback: ${codeSpan(op.rollback)}` : '',
    op.before || op.after
      ? `Before: ${codeSpan(op.before ?? '—')} · After: ${codeSpan(op.after ?? '—')}`
      : '',
    ...(op.warnings ?? []).map((w) => `⚠ ${mdText(w)}`),
  )
  return parts(head, body ? indent(body) : '')
}

export function markdown(b: OperationsBlock): string {
  const byId = new Map(b.operations.map((o, i) => [o.id, { o, n: i + 1 }]))
  if (!b.phases?.length) return items(b.operations.map((o, i) => opMarkdown(o, i + 1, b.language)))
  return b.phases
    .map((p) =>
      parts(
        `${idMark(p.id)}\n### ${mdText(p.title)}`,
        p.detail ? mdProse(p.detail) : '',
        items(
          p.ops
            .map((id) => byId.get(id))
            .filter((x): x is { o: Operation; n: number } => !!x)
            .map(({ o, n }) => opMarkdown(o, n, b.language)),
        ),
      ),
    )
    .join('\n\n')
}

export default defineBlock<OperationsBlock>({
  type: 'operations',
  category: 'changes',
  tags: ['migration', 'deploy', 'risk', 'sql', 'sdlc'],
  summary: 'Ordered operations with risk, locks and rollback.',
  example: {
    id: 'migration',
    type: 'operations',
    operations: [
      {
        id: 'add-col',
        kind: 'add-column',
        title: 'Add orders.status',
        detail: 'A nullable column, so no rewrite.',
        risk: 'low',
        reversible: true,
      },
    ],
  },
  shape,
  render,
  check,
  markdown,
  nodeIds,
})
