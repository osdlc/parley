/** Phases, workstreams and tasks as a tree on the left; one section per phase, workstream and task. */
import type { BlockOut, Section } from '../lib/doc.ts'
import { escapeHtml, moreSlot, oneOf, prose } from '../lib/doc.ts'
import type { ShapeOf } from '../lib/guard.ts'
import { itemAt, listOf, NODE } from '../lib/guard.ts'
import { idMark, mdLine, mdProse, mdText, parts } from '../lib/md-kit.ts'
import type { BlockBase, PlanBlock, PlanPhase, PlanStatus, PlanTask, Workstream } from './types.ts'
import { defineBlock } from './define.ts'

export const STATUSES: PlanStatus[] = ['todo', 'doing', 'done', 'blocked']

const TASK = {
  ...NODE,
  title: 'string',
  'status?': 'string',
  'milestone?': 'string',
  'gate?': 'string',
  'detail?': 'string',
} satisfies ShapeOf<PlanTask>

export const shape = {
  phases: listOf({
    ...NODE,
    title: 'string',
    'detail?': 'string',
    'gate?': 'string',
    'milestone?': 'string',
    'status?': 'string',
    workstreams: listOf({
      ...NODE,
      title: 'string',
      'detail?': 'string',
      tasks: listOf(TASK),
    } satisfies ShapeOf<Workstream>),
  } satisfies ShapeOf<PlanPhase>),
} satisfies ShapeOf<Omit<PlanBlock, keyof BlockBase>>

function meta(x: { status?: PlanStatus; milestone?: string; gate?: string }): string {
  const status = oneOf(x.status, STATUSES, undefined)
  const parts = [
    status ? `<span class="chip st-${status}">${status}</span>` : '',
    x.milestone ? `<span class="chip">${escapeHtml(x.milestone)}</span>` : '',
    x.gate ? `<span class="gate" title="gate">⚑ ${escapeHtml(x.gate)}</span>` : '',
  ].filter(Boolean)
  return parts.length ? `<span class="chips">${parts.join('')}</span>` : ''
}

export function render(b: PlanBlock): BlockOut {
  let n = 0
  const sections: Section[] = []
  const left = b.phases
    .map((ph) => {
      sections.push({
        id: ph.id,
        title: ph.title,
        source: ph.source,
        html: '',
      })
      const streams = ph.workstreams
        .map((ws) => {
          sections.push({
            id: ws.id,
            title: ws.title,
            source: ws.source,
            html: ws.detail ? `<h2>${escapeHtml(ws.title)}</h2>${prose(ws.detail)}` : '',
          })
          const tasks = ws.tasks
            .map((t) => {
              n += 1
              sections.push({
                id: t.id,
                n,
                title: t.title,
                source: t.source,
                html: t.detail ? `<h2>${n}. ${escapeHtml(t.title)}</h2>${prose(t.detail)}` : '',
              })
              return `<li class="row task ${oneOf(t.status, STATUSES, '')}" data-node="${escapeHtml(t.id)}"><span class="badge">${n}</span><div><div class="title">${escapeHtml(t.title)}</div><div class="sub">${meta(t)}</div>${moreSlot(t.id)}</div></li>`
            })
            .join('')
          return `<div class="ws"><div class="ws-title" data-node="${escapeHtml(ws.id)}">${escapeHtml(ws.title)}</div>${moreSlot(ws.id)}<ol class="rows">${tasks}</ol></div>`
        })
        .join('')
      return `<div class="group phase"><h2 data-node="${escapeHtml(ph.id)}">${escapeHtml(ph.title)} ${meta(ph)}</h2>${prose(ph.detail)}${streams}</div>`
    })
    .join('')
  return { left: `<div class="plan">${left}</div>`, sections }
}

export function check(b: PlanBlock, at: string): string[] {
  const errors: string[] = []
  if (!b.phases.length) errors.push(`${at}: needs at least one phase`)
  const status = (s: PlanStatus | undefined, where: string) => {
    if (s && !STATUSES.includes(s))
      errors.push(`${where}: \`status\` must be todo, doing, done or blocked`)
  }
  b.phases.forEach((ph, i) => {
    const phase = itemAt(at, 'phases', i, ph)
    status(ph.status, phase)
    if (!ph.workstreams.length) errors.push(`${phase}: needs at least one workstream`)
    ph.workstreams.forEach((ws, j) => {
      const stream = itemAt(phase, 'workstreams', j, ws)
      if (!ws.tasks.length) errors.push(`${stream}: needs at least one task`)
      ws.tasks.forEach((t, k) => status(t.status, itemAt(stream, 'tasks', k, t)))
    })
  })
  return errors
}

function tag(x: { status?: PlanStatus; milestone?: string; gate?: string }): string {
  return [
    x.status && x.status !== 'todo' ? x.status : '',
    x.milestone ? `milestone ${mdText(x.milestone)}` : '',
    x.gate ? `gate: ${mdText(x.gate)}` : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

export function markdown(b: PlanBlock): string {
  return b.phases
    .map((p) =>
      parts(
        `${idMark(p.id)}\n### ${mdText(p.title)}${tag(p) ? ` _(${tag(p)})_` : ''}`,
        p.detail ? mdProse(p.detail) : '',
        // A workstream is a heading, not a bold line, which the markdown checks reject (MD036).
        ...p.workstreams.map((w) =>
          parts(
            `${idMark(w.id)}\n#### ${mdText(w.title)}`,
            w.detail ? mdProse(w.detail) : '',
            w.tasks
              .map(
                (t) =>
                  `- [${t.status === 'done' ? 'x' : ' '}] ${mdText(t.title)}${tag(t) ? ` _(${tag(t)})_` : ''}${t.detail ? ` — ${mdLine(t.detail)}` : ''} ${idMark(t.id)}`,
              )
              .join('\n'),
          ),
        ),
      ),
    )
    .join('\n\n')
}

export default defineBlock<PlanBlock>({
  type: 'plan',
  category: 'work',
  tags: ['status', 'roadmap', 'sdlc'],
  summary: 'Phases, workstreams and tasks with gates.',
  example: {
    id: 'rollout',
    type: 'plan',
    phases: [
      {
        id: 'p1',
        title: 'Build',
        workstreams: [
          {
            id: 'ws-api',
            title: 'API',
            tasks: [
              {
                id: 't-endpoint',
                title: 'Add the endpoint',
              },
            ],
          },
        ],
      },
    ],
  },
  shape,
  render,
  check,
  markdown,
})
