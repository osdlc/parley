/** An ordered ladder where the first match wins; examples show the rung each one stops at. */
import type { BlockOut } from '../lib/doc.ts'
import { escapeHtml, prose } from '../lib/doc.ts'
import type { ShapeOf } from '../lib/guard.ts'
import { itemAt, listOf, NODE } from '../lib/guard.ts'
import { idMark, mdLine, mdText, parts } from '../lib/md-kit.ts'
import type { BlockBase, PrecedenceBlock, PrecedenceExample, Rung } from './types.ts'
import { defineBlock } from './define.ts'

export const shape = {
  rungs: listOf({ ...NODE, title: 'string', 'detail?': 'string' } satisfies ShapeOf<Rung>),
  'examples?': listOf({
    ...NODE,
    title: 'string',
    matches: 'string',
    'reason?': 'string',
  } satisfies ShapeOf<PrecedenceExample>),
} satisfies ShapeOf<Omit<PrecedenceBlock, keyof BlockBase>>

export function render(b: PrecedenceBlock): BlockOut {
  const number = new Map(b.rungs.map((r, i) => [r.id, i + 1]))
  const rungs = b.rungs
    .map(
      (r, i) =>
        `<li class="row" data-node="${escapeHtml(r.id)}"><span class="badge">${i + 1}</span><div><div class="title">${escapeHtml(r.title)}</div>${r.detail ? `<div class="sub">${escapeHtml(r.detail)}</div>` : ''}</div><span class="first">${i === 0 ? 'checked first' : i === b.rungs.length - 1 ? 'last resort' : ''}</span></li>`,
    )
    .join('')
  const examples = b.examples?.length
    ? `<div class="examples"><span class="eyebrow">Examples</span>${b.examples
        .map(
          (e) =>
            `<span class="example" data-node="${escapeHtml(e.id)}" title="${escapeHtml(e.reason ?? '')}">${escapeHtml(e.title)} <span class="arrow">→</span> <span class="badge">${number.get(e.matches) ?? '?'}</span></span>`,
        )
        .join('')}</div>`
    : ''
  const left = `<div class="ladder"><ol class="rows">${rungs}</ol>${examples}</div>`
  const byId = new Map(b.rungs.map((r) => [r.id, r]))
  const sections = [
    ...b.rungs.map((r, i) => ({
      id: r.id,
      n: i + 1,
      title: r.title,
      source: r.source,
      html: '',
    })),
    ...(b.examples ?? []).map((e) => {
      const rung = byId.get(e.matches)
      return {
        id: e.id,
        title: e.title,
        html: e.reason
          ? `<h2>${escapeHtml(e.title)}</h2><p class="muted">Stops at <a href="#" data-select="${escapeHtml(e.matches)}">${number.get(e.matches) ?? '?'}. ${escapeHtml(rung?.title ?? e.matches)}</a>.</p>${prose(e.reason)}`
          : '',
      }
    }),
  ]
  return { left, sections }
}

export function check(b: PrecedenceBlock, at: string): string[] {
  const errors: string[] = []
  if (b.rungs.length < 2) errors.push(`${at}: needs at least two rungs`)
  const ids = new Set(b.rungs.map((r) => r.id))
  ;(b.examples ?? []).forEach((e, i) => {
    if (!ids.has(e.matches))
      errors.push(`${itemAt(at, 'examples', i, e)}: \`matches\` "${e.matches}" is not a rung id`)
  })
  return errors
}

export function markdown(b: PrecedenceBlock): string {
  const n = new Map(b.rungs.map((r, i) => [r.id, i + 1]))
  const rungs = b.rungs
    .map(
      (r, i) =>
        `${i + 1}. **${mdText(r.title)}**${r.detail ? ` — ${mdLine(r.detail)}` : ''} ${idMark(r.id)}`,
    )
    .join('\n')
  const examples = b.examples?.length
    ? parts(
        'Examples:',
        b.examples
          .map(
            (e) =>
              `- ${mdText(e.title)} → ${n.get(e.matches) ?? '?'}. ${mdText(b.rungs.find((r) => r.id === e.matches)?.title ?? e.matches)}${e.reason ? ` — ${mdText(e.reason)}` : ''} ${idMark(e.id)}`,
          )
          .join('\n'),
      )
    : ''
  return parts('First match wins.', rungs, examples)
}

export default defineBlock<PrecedenceBlock>({
  type: 'precedence',
  category: 'logic',
  tags: ['rules', 'config'],
  summary: 'An ordered list where the first match wins.',
  example: {
    id: 'config-order',
    type: 'precedence',
    rungs: [
      {
        id: 'flag',
        title: 'Command-line flag',
      },
      {
        id: 'file',
        title: 'Config file',
      },
    ],
  },
  shape,
  render,
  check,
  markdown,
})
