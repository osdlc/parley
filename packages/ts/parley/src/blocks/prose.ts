import type { BlockOut } from '../lib/doc.ts'
import { escapeHtml, prose } from '../lib/doc.ts'
import { proseWords } from '../lib/prose-kit.ts'
import type { ShapeOf } from '../lib/guard.ts'
import { mdText, para } from '../lib/md-kit.ts'
import type { BlockBase, ProseBlock, ProseTone } from './types.ts'
import { defineBlock } from './define.ts'

export const shape = {
  text: 'string',
  'tone?': 'string',
  'cite?': 'string',
} satisfies ShapeOf<Omit<ProseBlock, keyof BlockBase>>

/** Each tone's label (read by a screen reader and shown with the icon) and icon. */
const TONES: Record<ProseTone, { label: string; icon: string }> = {
  note: { label: 'Note', icon: 'ℹ︎' },
  tip: { label: 'Tip', icon: '✓' },
  warn: { label: 'Warning', icon: '⚠︎' },
  danger: { label: 'Danger', icon: '✖︎' },
  quote: { label: 'Quote', icon: '' },
}
const TONE_NAMES = Object.keys(TONES)

const tone = (b: ProseBlock): ProseTone | undefined =>
  b.tone && Object.hasOwn(TONES, b.tone) ? b.tone : undefined

/** Compact on purpose: the bundle has no minifier. */
const TONE_CSS = `.prose-block[data-tone]{border-left-width:3px}
.prose-block[data-tone]{border-left-color:var(--tc);background:var(--ts)}
.callout-note{--tc:var(--accent);--ts:var(--accent-soft);--tt:var(--accent)}
.callout-tip{--tc:var(--ok);--ts:var(--ok-soft);--tt:var(--ok-text)}
.callout-warn{--tc:var(--warn);--ts:var(--warn-soft);--tt:var(--warn-text)}
.callout-danger{--tc:var(--danger);--ts:var(--danger-soft);--tt:var(--danger-text)}
.callout-quote{--tc:var(--line-strong);--ts:transparent}
.prose-block[data-tone]:hover{box-shadow:inset 0 0 0 1px var(--tc)}
.callout-label{margin:0 0 2px;font:600 11px var(--sans);text-transform:uppercase;letter-spacing:.06em;color:var(--tt)}
.callout-quote{margin-block:0;margin-right:0}
.callout-quote .callout-text{margin:0;font-style:italic}
.callout-cite{margin-top:4px;color:color-mix(in srgb,var(--muted) 75%,var(--fg));font-size:13px}
.callout-cite::before{content:"— "}
.callout-cite p{display:inline;margin:0}
`

export const css = (b: ProseBlock): string => (tone(b) ? TONE_CSS : '')

export function render(b: ProseBlock): BlockOut {
  const t = tone(b)
  const id = escapeHtml(b.id)
  let left: string
  if (!t) left = `<div class="prose-block" data-node="${id}">${prose(b.text)}</div>`
  else if (t === 'quote')
    left = `<figure class="prose-block callout-quote" data-tone="quote" data-node="${id}"><blockquote class="callout-text">${prose(b.text)}</blockquote>${b.cite ? `<figcaption class="callout-cite">${prose(b.cite)}</figcaption>` : ''}</figure>`
  else {
    const { label, icon } = TONES[t]
    left = `<div class="prose-block callout-${t}" data-tone="${t}" role="note" data-node="${id}"><p class="callout-label"><span aria-hidden="true">${icon}</span> ${label}</p>${prose(b.text)}</div>`
  }
  const title = b.title ?? proseWords(b.text).split(' ').slice(0, 6).join(' ')
  return {
    left,
    sections: [{ id: b.id, title, html: '', source: b.source }],
  }
}

export function check(b: ProseBlock, at: string): string[] {
  const errors: string[] = []
  if (b.tone !== undefined && !Object.hasOwn(TONES, b.tone))
    errors.push(`${at}: \`tone\` must be one of ${TONE_NAMES.join(', ')}`)
  else if (b.cite !== undefined && b.tone !== 'quote')
    errors.push(`${at}: \`cite\` goes with \`tone: "quote"\``)
  return errors
}

/** A callout becomes a bold label and a quotation; a quote adds its source. */
export function markdown(b: ProseBlock): string {
  const t = tone(b)
  if (!t) return para(b.text)
  const quote = (s: string) =>
    s
      .split('\n')
      .map((l) => (l ? `> ${l}` : '>'))
      .join('\n')
  if (t === 'quote') return quote(para(b.text) + (b.cite ? `\n\n— ${mdText(b.cite)}` : ''))
  return quote(`**${TONES[t].label}**\n\n${para(b.text)}`)
}

export default defineBlock<ProseBlock>({
  type: 'prose',
  category: 'writing',
  tags: ['text', 'callout', 'quote'],
  summary: 'Paragraphs of text, or a callout or quote.',
  example: {
    id: 'intro',
    type: 'prose',
    text: 'We plan to split the orders table.\n\nThis page explains why.',
  },
  shape,
  render,
  check,
  markdown,
  css,
})
