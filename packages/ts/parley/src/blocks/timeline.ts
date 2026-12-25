/** Dated events as a list, in time order, under their group or their day; one section per event. */
import type { BlockOut, Section } from '../lib/doc.ts'
import { escapeHtml, linkHtml, linkTarget, moreSlot, prose } from '../lib/doc.ts'
import { type Tone, TONES, toneOf } from '../lib/data.ts'
import type { ShapeOf } from '../lib/guard.ts'
import { itemAt, listOf, NODE } from '../lib/guard.ts'
import { codeSpan, idMark, mdLine, mdTarget, mdText, parts } from '../lib/md-kit.ts'
import type { BlockBase, TimelineBlock, TimelineEvent } from './types.ts'
import { defineBlock } from './define.ts'

export const shape = {
  events: listOf({
    ...NODE,
    title: 'string',
    at: 'string',
    'end?': 'string',
    'lane?': 'string',
    'group?': 'string',
    'kind?': 'string',
    'tone?': 'string',
    'label?': 'string',
    'summary?': 'string',
    'detail?': 'string',
    'href?': 'string',
  } satisfies ShapeOf<TimelineEvent>),
  'lanes?': { list: 'string' },
  'kinds?': { record: 'string' },
} satisfies ShapeOf<Omit<TimelineBlock, keyof BlockBase>>

/** Shown with the tone word, so a tone is never colour alone. */
const GLYPH: Record<Tone, string> = { ok: '✓', warn: '!', bad: '✕', skip: '–' }

const isTone = (s: string): s is Tone => (TONES as readonly string[]).includes(s)

const WHEN =
  /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?$/

/** The instant `s` names, in ms; a time with no zone reads as UTC. Undefined when `s` is not ISO or not a real date. */
export function instant(s: string): number | undefined {
  const m = WHEN.exec(s)
  if (!m) return undefined
  const [y, mo, d, h, mi, sec] = m.slice(1, 7).map((x) => Number(x ?? 0)) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ]
  if (h > 23 || mi > 59 || sec > 59) return undefined
  if (m[7] && m[7] !== 'Z' && (Number(m[7].slice(1, 3)) > 14 || Number(m[7].slice(4)) > 59))
    return undefined
  const day = new Date(Date.UTC(y, mo - 1, d))
  if (day.getUTCFullYear() !== y || day.getUTCMonth() !== mo - 1 || day.getUTCDate() !== d)
    return undefined
  const zone = m[7]
  const minutes =
    zone && zone !== 'Z'
      ? (zone[0] === '-' ? -1 : 1) * (Number(zone.slice(1, 3)) * 60 + Number(zone.slice(4)))
      : 0
  return day.getTime() + ((h * 60 + mi) * 60 + sec) * 1000 - minutes * 60_000
}

const dayOf = (s: string) => s.slice(0, 10)
/** The clock part as written, `09:02Z`; empty for a date. */
const clockOf = (s: string) => (s.length > 10 ? s.slice(11) : '')

const eventsOf = (b: TimelineBlock) => (Array.isArray(b.events) ? b.events : [])

/** The events in time order; events at the same instant keep the order written. */
function sorted(b: TimelineBlock): TimelineEvent[] {
  return eventsOf(b)
    .map((e, i) => ({ e, i, t: instant(e.at) ?? 0 }))
    .sort((x, y) => x.t - y.t || x.i - y.i)
    .map((x) => x.e)
}

const grouped = (events: readonly TimelineEvent[]) => events.some((e) => e.group !== undefined)

interface Bucket {
  title: string
  events: TimelineEvent[]
}

/**
 * Events under their `group`, in the order the groups are first written, each group in time order.
 * Without groups, the events in time order, a new day starting whenever the written day changes, so
 * the order is never changed by it (with mixed zones a day can come up twice).
 */
function buckets(b: TimelineBlock, byGroup: boolean): Bucket[] {
  const out: Bucket[] = []
  const events = sorted(b)
  if (!byGroup) {
    for (const e of events) {
      const day = dayOf(e.at)
      if (out.at(-1)?.title !== day) out.push({ title: day, events: [] })
      out.at(-1)!.events.push(e)
    }
    return out
  }
  const by = new Map<string, Bucket>()
  for (const e of eventsOf(b)) {
    const key = e.group ?? ''
    if (by.has(key)) continue
    const bucket = { title: key, events: [] }
    by.set(key, bucket)
    out.push(bucket)
  }
  for (const e of events) by.get(e.group ?? '')!.events.push(e)
  return out
}

/** A day heading is left out when the one day is already in the block's title. */
const headed = (b: TimelineBlock, bs: Bucket[], byGroup: boolean) =>
  byGroup || bs.length !== 1 || !b.title?.includes(bs[0]!.title)

/** When an event happened as written: the clock alone under a day heading, the whole `at` otherwise. */
function when(e: TimelineEvent, byDay: boolean): string {
  const start = byDay ? clockOf(e.at) : e.at.replace('T', ' ')
  if (!e.end) return start
  const end =
    dayOf(e.end) === dayOf(e.at) && e.end.length > 10 ? clockOf(e.end) : e.end.replace('T', ' ')
  return start ? `${start} → ${end}` : dayOf(e.end) === dayOf(e.at) ? '' : `→ ${end}`
}

/** The event's own tone, else the tone its `kind` word maps to. */
const toneFor = (b: TimelineBlock, e: TimelineEvent): Tone | undefined =>
  e.tone && isTone(e.tone) ? e.tone : e.kind !== undefined ? toneOf(e.kind, b.kinds) : undefined

function row(b: TimelineBlock, e: TimelineEvent, byDay: boolean): string {
  const tone = toneFor(b, e)
  const word = e.kind ?? tone
  const chips = [
    e.lane !== undefined ? `<span class="chip tl-lane">${escapeHtml(e.lane)}</span>` : '',
    word !== undefined
      ? `<span class="chip${tone ? ` tone-${tone}` : ''}">${tone ? `<span aria-hidden="true">${GLYPH[tone]}</span> ` : ''}${escapeHtml(word)}</span>`
      : '',
    e.label ? `<code>${escapeHtml(e.label)}</code>` : '',
  ].filter(Boolean)
  const title = escapeHtml(e.title)
  const time = when(e, byDay) || 'all day'
  const stamp = `<time class="tl-at" datetime="${escapeHtml(e.at)}">${escapeHtml(time)}</time>`
  return `<li class="row tl-item" data-node="${escapeHtml(e.id)}">${stamp}<div><span class="title">${e.href ? linkHtml(title, escapeHtml(e.href)) : title}</span>${chips.length ? ` <span class="chips">${chips.join('')}</span>` : ''}${e.summary ? `<div class="sub">${escapeHtml(e.summary)}</div>` : ''}${moreSlot(e.id)}</div></li>`
}

const CSS = `.tl-day{margin:16px 0 0;font-size:14px}
.tl-day:first-child{margin-top:0}
.tl-item{align-items:baseline}
.tl-item:has(.more[open]){align-items:start}
.tl-at{min-width:5.5em;font:12.5px var(--mono);font-variant-numeric:tabular-nums;color:var(--muted);white-space:nowrap}
.tl-item .chips{margin-left:6px;vertical-align:middle}
.tl-item .chip{white-space:nowrap}
.tl-item .tl-lane{box-shadow:inset 0 0 0 1px var(--line)}
.tl-item .chips{align-items:center}
.tl-item code{font-size:12px;line-height:1.4}
`

export const css = CSS

export function render(b: TimelineBlock): BlockOut {
  const byGroup = grouped(eventsOf(b))
  const bs = buckets(b, byGroup)
  const head = headed(b, bs, byGroup)
  const left = bs
    .map(
      (g) =>
        `${head ? `<h3 class="tl-day">${escapeHtml(g.title)}</h3>` : ''}<ul class="rows">${g.events.map((e) => row(b, e, !byGroup)).join('')}</ul>`,
    )
    .join('')
  const sections: Section[] = bs
    .flatMap((g) => g.events)
    .map((e) => ({
      id: e.id,
      title: e.title,
      source: e.source,
      html: e.detail ? `<h2>${escapeHtml(e.title)}</h2>${prose(e.detail)}` : '',
    }))
  return { left: `<div class="timeline">${left}</div>`, sections }
}

const DATE_HINT = 'a real date, YYYY-MM-DD, or a date-time such as 2026-10-12T09:02Z'

export function check(b: TimelineBlock, at: string): string[] {
  const errors: string[] = []
  if (!b.events.length) errors.push(`${at}: \`events\` needs at least one event`)
  const lanes = Array.isArray(b.lanes) ? b.lanes : undefined
  if (lanes) {
    if (!lanes.length)
      errors.push(`${at}: \`lanes\` needs at least one name; leave it out for none`)
    const seen = new Set<string>()
    for (const l of lanes) {
      if (!l.trim()) errors.push(`${at}: a lane name must not be blank`)
      else if (seen.has(l)) errors.push(`${at}: lane "${l}" is listed twice`)
      seen.add(l)
    }
  }
  for (const [word, tone] of Object.entries(b.kinds ?? {}))
    if (!isTone(tone)) errors.push(`${at}: \`kinds.${word}\` must be ${TONES.join(', ')}`)
  const some = grouped(b.events)
  b.events.forEach((e, i) => {
    const where = itemAt(at, 'events', i, e)
    const start = instant(e.at)
    if (start === undefined) errors.push(`${where}: \`at\` must be ${DATE_HINT}`)
    if (e.end !== undefined) {
      const end = instant(e.end)
      if (end === undefined) errors.push(`${where}: \`end\` must be ${DATE_HINT}`)
      else if (start !== undefined && end < start) errors.push(`${where}: \`end\` is before \`at\``)
    }
    if (e.tone !== undefined && !isTone(e.tone))
      errors.push(`${where}: \`tone\` must be ${TONES.join(', ')}`)
    if (lanes?.length && e.lane !== undefined && !lanes.includes(e.lane))
      errors.push(`${where}: \`lane\` "${e.lane}" is not in \`lanes\`: ${lanes.join(', ')}`)
    if (some && e.group === undefined)
      errors.push(`${where}: with \`group\` on any event, every event needs one`)
    if (e.href !== undefined && !linkTarget(e.href))
      errors.push(
        `${where}: \`href\` must be an http or https link, mailto:, a #anchor or a repo path; other schemes cannot be opened`,
      )
  })
  return errors
}

function line(b: TimelineBlock, e: TimelineEvent, byDay: boolean): string {
  const note = [e.lane, e.kind ?? toneFor(b, e)]
    .filter((x): x is string => !!x)
    .map(mdText)
    .join(', ')
  const text = mdText(e.title)
  const title = e.href && linkTarget(escapeHtml(e.href)) ? `[${text}](${mdTarget(e.href)})` : text
  const more = e.summary
    ? mdText(e.summary)
    : e.detail
      ? mdLine(e.detail.trim().split('\n')[0]!)
      : ''
  const time = when(e, byDay)
  return `- ${time ? `${codeSpan(time)} ` : ''}${title}${note ? ` _(${note})_` : ''}${e.label ? ` ${codeSpan(e.label)}` : ''}${more ? ` — ${more}` : ''} ${idMark(e.id)}`
}

export function markdown(b: TimelineBlock): string {
  const byGroup = grouped(eventsOf(b))
  const bs = buckets(b, byGroup)
  const head = headed(b, bs, byGroup)
  return parts(
    ...bs.map((g) =>
      parts(head && `### ${mdText(g.title)}`, g.events.map((e) => line(b, e, !byGroup)).join('\n')),
    ),
  )
}

export default defineBlock<TimelineBlock>({
  type: 'timeline',
  category: 'work',
  tags: ['dates', 'incident', 'release', 'changelog', 'commits', 'sdlc'],
  summary: 'Dated events as a list: incidents, changelogs, commits.',
  example: {
    id: 'incident',
    type: 'timeline',
    title: 'Outage, 2026-10-12',
    events: [
      {
        id: 'e-alert',
        at: '2026-10-12T09:02Z',
        lane: 'pager',
        title: 'p95 alert fires',
        tone: 'bad',
      },
      {
        id: 'e-roll',
        at: '2026-10-12T09:20Z',
        lane: 'sam',
        title: 'Rollback of 3602',
        tone: 'ok',
      },
    ],
  },
  shape,
  render,
  check,
  markdown,
  css,
})
