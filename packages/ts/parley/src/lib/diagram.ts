/**
 * Two diagram renderers with no dependencies, in the two shapes people already
 * read: a sequence diagram (participants, lifelines, messages in order) and a
 * flowchart laid out top to bottom (one column, forward skips routed on the
 * right, loops on the left). Each also emits its mermaid source, so a document
 * can be pasted into any mermaid renderer.
 */
import { ctl } from './page/icons.ts'
import { escapeHtml } from './doc.ts'
import { cut } from './prose-kit.ts'

export interface SeqParticipant {
  id: string
  label: string
}
export interface SeqMessage {
  id: string
  n: number
  from: string
  to: string
  label: string
  kind: 'call' | 'await' | 'return' | 'emit' | 'error' | 'branch' | 'loop'
  /** For a branch: the condition and where it goes. */
  note?: string | undefined
}

function svgText(x: number, y: number, text: string, cls: string, anchor = 'middle'): string {
  return `<text x="${x}" y="${y}" class="${cls}" text-anchor="${anchor}">${escapeHtml(text)}</text>`
}

/** The label on at most two lines of `max` characters, broken at a space; the second is cut to fit. */
function twoLines(s: string, max: number): string[] {
  if (s.length <= max) return [s]
  const space = s.lastIndexOf(' ', max)
  // A first line under a third full reads worse than a word broken across the two.
  const at = space > max / 3 ? space : max
  return [s.slice(0, at), cut(s.slice(at).trimStart(), max)]
}

/** What the page shows over a drawn part whose words were cut (`data-tip`); '' when they all show. */
const tipOf = (full: string, ...shown: string[]) =>
  shown.some((s) => s.endsWith('…')) ? ` data-tip="${escapeHtml(full)}"` : ''

/** A sequence diagram. Participants are columns; messages are rows in order. */
export function sequenceSvg(
  participants: SeqParticipant[],
  messages: SeqMessage[],
  label = 'Sequence diagram',
): string {
  const colW = Math.max(170, ...participants.map((p) => p.label.length * 7 + 40))
  const left = 30
  const headH = 30
  const rowH = 46
  const x = new Map(participants.map((p, i) => [p.id, left + colW / 2 + i * colW]))
  const width = left * 2 + participants.length * colW
  const top = 10
  const bodyTop = top + headH + 16
  const height = bodyTop + messages.length * rowH + 24
  const parts = participants
    .map((p) => {
      const cx = x.get(p.id)!
      const shown = cut(p.label, Math.floor((colW - 30) / 7))
      return `<g class="seq-part"${tipOf(p.label, shown)}><line x1="${cx}" y1="${top + headH}" x2="${cx}" y2="${height - 10}" class="lifeline"/><rect x="${cx - colW / 2 + 12}" y="${top}" width="${colW - 24}" height="${headH}" rx="6" class="part"/>${svgText(cx, top + headH / 2 + 4, shown, 'part-label')}</g>`
    })
    .join('')
  const msgs = messages
    .map((m, i) => {
      const y = bodyTop + i * rowH + rowH / 2
      const x1 = x.get(m.from) ?? left
      const x2 = x.get(m.to) ?? left
      const band = `<rect x="${left - 10}" y="${y - rowH / 2 + 2}" width="${width - left * 2 + 20}" height="${rowH - 4}" rx="6" class="band"/>`
      const label = `${m.n}. ${m.label}`
      if (m.kind === 'branch') {
        const bx = Math.min(x1, x2) - 60
        const full = `${label}${m.note ? ' · ' + m.note : ''}`
        const shown = cut(full, Math.floor((Math.abs(x2 - x1) + 100) / 6.4))
        return `<g class="seq-msg ${m.kind}" data-node="${escapeHtml(m.id)}"${tipOf(full, shown)}>${band}<rect x="${bx}" y="${y - 15}" width="${Math.abs(x2 - x1) + 120}" height="30" rx="4" class="alt"/>${svgText(bx + 8, y - 2, 'alt', 'alt-tag', 'start')}${svgText(bx + 8, y + 11, shown, 'alt-text', 'start')}</g>`
      }
      if (x1 === x2) {
        // self message: a small loop to the right
        const d = `M ${x1} ${y - 10} h 28 v 20 h -28`
        const shown = cut(label, 44)
        return `<g class="seq-msg ${m.kind}" data-node="${escapeHtml(m.id)}"${tipOf(label, shown)}>${band}<path d="${d}" class="arrow ${m.kind}" marker-end="url(#${m.kind === 'return' ? 'open' : m.kind === 'emit' ? 'open' : 'head'})"/>${svgText(x1 + 34, y + 4, shown, 'msg', 'start')}</g>`
      }
      const dir = x2 > x1 ? 1 : -1
      const mid = (x1 + x2) / 2
      const marker =
        m.kind === 'return' || m.kind === 'emit' ? 'open' : m.kind === 'error' ? 'cross' : 'head'
      const shown = cut(label, Math.floor(Math.abs(x2 - x1) / 6.4))
      return `<g class="seq-msg ${m.kind}" data-node="${escapeHtml(m.id)}"${tipOf(label, shown)}>${band}<line x1="${x1}" y1="${y}" x2="${x2 - dir * 6}" y2="${y}" class="arrow ${m.kind}" marker-end="url(#${marker})"/>${svgText(mid, y - 6, shown, 'msg')}</g>`
    })
    .join('')
  return `<svg class="diagram seq" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="--dw:${width}" role="group" aria-label="${escapeHtml(label)}">${DEFS}${parts}${msgs}</svg>`
}

export interface FlowNode {
  id: string
  n: number
  label: string
  sub?: string
  shape: 'rect' | 'diamond' | 'stadium' | 'wait'
}
export interface FlowEdgeOut {
  from: string
  to: string
  label?: string | undefined
}

/** A top-down flowchart: one column of nodes, skips routed on the right, loops on the left. */
export function flowchartSvg(
  nodes: FlowNode[],
  edges: FlowEdgeOut[],
  label = 'Flow diagram',
): string {
  const w = 260
  const gap = 32
  const lineH = 14
  const cx = 230
  const width = 460
  const idx = new Map(nodes.map((n, i) => [n.id, i]))
  // A diamond has less room above and below its middle, so its two lines are shorter and it is taller.
  const texts = nodes.map((n) => {
    const label = `${n.n}. ${n.label}`
    if (n.shape !== 'diamond') return twoLines(label, 34)
    return label.length <= 26 ? [label] : twoLines(label, 22)
  })
  const hs = texts.map((t, i) =>
    t.length < 2 ? 46 : nodes[i]!.shape === 'diamond' ? 46 + 2 * lineH : 46 + lineH,
  )
  let next = 24
  const ys = hs.map((h) => {
    const y = next + h / 2
    next += h + gap
    return y
  })
  const yOf = (i: number) => ys[i]!
  const half = (i: number) => hs[i]! / 2
  const height = next
  const shapes = nodes
    .map((n, i) => {
      const y = yOf(i)
      const h = hs[i]!
      let shape = ''
      if (n.shape === 'diamond')
        shape = `<path d="M ${cx} ${y - h / 2 - 6} L ${cx + w / 2 - 20} ${y} L ${cx} ${y + h / 2 + 6} L ${cx - w / 2 + 20} ${y} Z" class="shape"/>`
      else if (n.shape === 'stadium')
        shape = `<rect x="${cx - w / 2}" y="${y - h / 2}" width="${w}" height="${h}" rx="${h / 2}" class="shape"/>`
      else if (n.shape === 'wait')
        shape = `<rect x="${cx - w / 2}" y="${y - h / 2}" width="${w}" height="${h}" rx="6" class="shape"/><line x1="${cx - w / 2 + 6}" y1="${y - h / 2}" x2="${cx - w / 2 + 6}" y2="${y + h / 2}" class="shape-line"/><line x1="${cx + w / 2 - 6}" y1="${y - h / 2}" x2="${cx + w / 2 - 6}" y2="${y + h / 2}" class="shape-line"/>`
      else
        shape = `<rect x="${cx - w / 2}" y="${y - h / 2}" width="${w}" height="${h}" rx="6" class="shape"/>`
      const text = texts[i]!
      const sub = n.sub ? cut(n.sub, n.shape === 'diamond' && text.length > 1 ? 18 : 40) : ''
      // The lines are centred on the shape as one group.
      const first = y + (sub ? 0 : 4) - ((text.length - 1) * lineH) / 2
      const words = text.map((t, j) => svgText(cx, first + j * lineH, t, 'node-label')).join('')
      const under = sub ? svgText(cx, first + text.length * lineH, sub, 'node-sub') : ''
      const full = `${n.n}. ${n.label}${n.sub ? ` · ${n.sub}` : ''}`
      return `<g class="fc-node ${n.shape}" data-node="${escapeHtml(n.id)}"${tipOf(full, ...text, sub)}>${shape}${words}${under}</g>`
    })
    .join('')
  let rightLanes = 0
  let leftLanes = 0
  const labels: string[] = []
  const lines = edges
    .map((e) => {
      const a = idx.get(e.from)
      const b = idx.get(e.to)
      if (a == null || b == null) return ''
      const ya = yOf(a)
      const yb = yOf(b)
      if (b === a + 1) {
        const y1 = ya + half(a) + (nodes[a]?.shape === 'diamond' ? 6 : 0)
        const y2 = yb - half(b) - (nodes[b]?.shape === 'diamond' ? 6 : 0) - 6
        if (e.label) labels.push(labelAt(e.label, cx + 10, (y1 + y2) / 2, 'start'))
        return `<g class="fc-edge"><line x1="${cx}" y1="${y1}" x2="${cx}" y2="${y2}" class="edge" marker-end="url(#fhead)"/></g>`
      }
      const forward = b > a
      const lane = forward ? rightLanes++ : leftLanes++
      const xs = forward ? cx + w / 2 : cx - w / 2
      const xr = forward ? cx + w / 2 + 26 + lane * 16 : cx - w / 2 - 26 - lane * 16
      const yEnd = yb - half(b) - 6
      const d = `M ${xs} ${ya} H ${xr} V ${yb - half(b) - 14} H ${cx + (forward ? 20 : -20)} V ${yEnd}`
      if (e.label) labels.push(labelAt(e.label, xr, (ya + yb) / 2, 'middle'))
      return `<g class="fc-edge ${forward ? 'skip' : 'loop'}"><path d="${d}" class="edge" marker-end="url(#fhead)"/></g>`
    })
    .join('')
  return `<svg class="diagram fc" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="--dw:${width}" role="group" aria-label="${escapeHtml(label)}">${DEFS}${lines}${labels.join('')}${shapes}</svg>`
}

function labelAt(text: string, x: number, y: number, anchor: string): string {
  const tw = text.length * 6.2 + 10
  const lx = anchor === 'start' ? x + tw / 2 : x
  return `<g class="edge-label"><rect x="${lx - tw / 2}" y="${y - 9}" width="${tw}" height="16" rx="4" class="label-bg"/>${svgText(lx, y + 3, text, 'edge-text')}</g>`
}

const DEFS = `<defs>
<marker id="head" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" class="mk"/></marker>
<marker id="open" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10" class="mk-open"/></marker>
<marker id="cross" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M 1 1 L 9 9 M 9 1 L 1 9" class="mk-cross"/></marker>
<marker id="fhead" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M 0 0 L 10 5 L 0 10 z" class="mk"/></marker>
</defs>`

/**
 * The diagram plus its mermaid source behind a disclosure, with a copy button inside it. The
 * `diagram-bleed` wrapper lets a wide diagram use the reading pane's full width; past that,
 * `diagram-scroll` scrolls it sideways.
 */
export function diagramBlock(svg: string, mermaid: string, id: string): string {
  return `<div class="diagram-bleed"><div class="diagram-wrap"><div class="diagram-scroll">${svg}</div></div></div><details class="mermaid-src"><summary>Mermaid source</summary><button type="button" class="quiet copy" data-copy="mm-${escapeHtml(id)}" title="Copy">${ctl('copy', 'Copy')}</button><pre id="mm-${escapeHtml(id)}">${escapeHtml(mermaid)}</pre></details>`
}

/**
 * Mermaid ids `<prefix>0`, `<prefix>1`, … in the order keys are first asked for. A key's own
 * text could be a reserved word (`end`) or collide once cleaned (`a.b`, `a-b`).
 */
export function mmIds(prefix: string): (key: string) => string {
  const ids = new Map<string, string>()
  return (key) => {
    if (!ids.has(key)) ids.set(key, `${prefix}${ids.size}`)
    return ids.get(key)!
  }
}

/** Text safe inside a mermaid label: line breaks become spaces; `#`, `"`, `;` and `]` mermaid entities. */
const MM_ENTITY: Record<string, string> = { '#': '#35;', '"': '#quot;', ';': '#59;', ']': '#93;' }
export const mmText = (s: string) =>
  s.replace(/\s+/g, ' ').replace(/[#";\]]/g, (c) => MM_ENTITY[c]!)
