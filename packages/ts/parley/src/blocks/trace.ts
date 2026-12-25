/** A request walked through ordered candidates; one section per step. */
import type { BlockOut } from '../lib/doc.ts'
import { escapeHtml, moreSlot, oneOf, prose } from '../lib/doc.ts'
import type { ShapeOf } from '../lib/guard.ts'
import { listOf, NODE } from '../lib/guard.ts'
import { idMark, indent, mdProse, mdText, parts } from '../lib/md-kit.ts'
import type { BlockBase, TraceBlock, TraceStep } from './types.ts'
import { defineBlock } from './define.ts'

export const shape = {
  'input?': 'string',
  steps: listOf({
    ...NODE,
    title: 'string',
    outcome: 'string',
    reason: 'string',
    'detail?': 'string',
  } satisfies ShapeOf<TraceStep>),
  'outcomes?': { record: 'string' },
} satisfies ShapeOf<Omit<TraceBlock, keyof BlockBase>>

export const TONES = ['ok', 'warn', 'bad', 'skip'] as const
type Tone = (typeof TONES)[number]

function tone(outcome: string, map?: TraceBlock['outcomes']): Tone {
  // A mapped tone `check` rejects falls back to the built-in words, so it never reaches a class name.
  const mapped =
    map && Object.hasOwn(map, outcome) ? oneOf(map[outcome], TONES, undefined) : undefined
  if (mapped) return mapped
  const o = String(outcome).toLowerCase()
  if (/^(chosen|ok|match|selected|hit)$/.test(o)) return 'ok'
  if (/^(error|fail|failed|refused)$/.test(o)) return 'bad'
  if (/^(cooling|warn|degraded|retry)$/.test(o)) return 'warn'
  return 'skip'
}

export function render(b: TraceBlock): BlockOut {
  const rows = b.steps
    .map((s, i) => {
      const t = tone(s.outcome, b.outcomes)
      return `<li class="row trace-step ${t}" data-node="${escapeHtml(s.id)}"><span class="badge">${i + 1}</span><div><div class="title">${escapeHtml(s.title)} <span class="chip tone-${t}">${escapeHtml(s.outcome)}</span></div><div class="sub">${escapeHtml(s.reason)}</div>${moreSlot(s.id)}</div></li>`
    })
    .join('')
  const left = `<div class="trace">${b.input ? `<div class="trace-input"><span class="eyebrow">Request</span> ${escapeHtml(b.input)}</div>` : ''}<ol class="rows">${rows}</ol></div>`
  const sections = b.steps.map((s, i) => {
    return {
      id: s.id,
      n: i + 1,
      title: s.title,
      source: s.source,
      html: s.detail ? `<h2>${i + 1}. ${escapeHtml(s.title)}</h2>${prose(s.detail)}` : '',
    }
  })
  return { left, sections }
}

export function check(b: TraceBlock, at: string): string[] {
  const errors: string[] = []
  if (!b.steps.length) errors.push(`${at}: needs at least one step`)
  for (const [k, v] of Object.entries(b.outcomes ?? {}))
    if (!oneOf(v, TONES, undefined))
      errors.push(`${at}: \`outcomes.${k}\` must be ok, warn, bad or skip`)
  const ends = b.steps.filter((s) => tone(s.outcome, b.outcomes) === 'ok').length
  if (ends > 1) errors.push(`${at}: more than one step ends the walk (${ends} with a good outcome)`)
  return errors
}

export function markdown(b: TraceBlock): string {
  return parts(
    b.input ? `Input: ${mdText(b.input)}` : '',
    b.steps
      .map(
        (s, i) =>
          `${i + 1}. **${mdText(s.title)}** — ${mdText(s.outcome)}: ${mdText(s.reason)} ${idMark(s.id)}${s.detail ? `\n${indent(mdProse(s.detail))}` : ''}`,
      )
      .join('\n'),
  )
}

export default defineBlock<TraceBlock>({
  type: 'trace',
  category: 'logic',
  tags: ['routing', 'debug'],
  summary: 'One request walked through candidates in order.',
  example: {
    id: 'routing',
    type: 'trace',
    steps: [
      {
        id: 'try-cache',
        title: 'cache',
        outcome: 'skip',
        reason: 'No entry for this key.',
      },
      {
        id: 'try-db',
        title: 'database',
        outcome: 'chosen',
        reason: 'Found the row.',
      },
    ],
  },
  shape,
  render,
  check,
  markdown,
})
