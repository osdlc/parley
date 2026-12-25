/** Styles for the blocks in the centre column. */
import { REGION_CSS } from '../regions.ts'

/** Prose, annotated text, rows and matrix blocks. */
export const BLOCK_CSS = `\
/* Blocks in the centre */
.block + .block { margin-top: 26px; padding-top: 22px; border-top: 1px solid var(--line); }
.heading-block + .block { margin-top: 10px; padding-top: 0; border-top: 0; }
.block-title { font-size: 11px; font-weight: 600; color: var(--muted); text-transform: uppercase; letter-spacing: .06em; margin-bottom: 8px; }
.prose-block { max-width: 70ch; cursor: pointer; padding: 8px 12px; margin-left: -12px; border-radius: var(--radius-sm); border: 1px solid transparent; }
.prose-block:hover { background: var(--code-bg); }
.code-block { max-width: 100ch; cursor: pointer; padding: 8px 12px; margin-left: -12px; border-radius: var(--radius-sm); border: 1px solid transparent; }
.code-block:hover { border-color: var(--line); }
.code-block.on { border-color: var(--accent); background: var(--accent-soft); }
.code-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 4px; }
.code-lang { font: 600 11px var(--mono); text-transform: uppercase; }
.code-head .copy { padding: 1px 8px; font-size: 11px; border-radius: 999px; }
.code-block pre.code { font: 12.5px/1.5 var(--mono); white-space: pre; tab-size: 4; background: var(--code-bg); border-radius: var(--radius-sm); padding: 10px 12px; margin: 0; }
.code-caption { margin-top: 6px; font-size: 13px; }
.prose-block.on { border-color: var(--accent); background: var(--accent-soft); }

/* Annotated text */
.sql { font: 12.5px/1.65 var(--mono); background: var(--pane); border: 1px solid var(--line); border-radius: var(--radius); padding: 14px 16px; overflow-x: auto; white-space: pre; box-shadow: 0 1px 2px rgba(0,0,0,.04); }
.sql .seg { border-radius: 3px; transition: background .12s; }
.sql .seg.peek { background: var(--hi); }
.sql .seg.on { background: var(--hi); box-shadow: 0 0 0 1.5px var(--accent); }
.sql .seg.on.inner { background: var(--hi-strong); }
.sql .kw { color: var(--kw); font-weight: 600; }
.badge { display: inline-flex; align-items: center; justify-content: center; min-width: 17px; height: 17px; padding: 0 5px; margin: 0 5px 0 0; border: 0; border-radius: 999px; background: var(--badge); color: var(--pane); font: 600 10.5px/1 var(--sans); cursor: pointer; vertical-align: text-bottom; }
.badge.on { background: var(--accent-fill); color: #fff; outline: 2px solid var(--accent-soft); }

/* Rows: operations */
.rows { list-style: none; margin: 10px 0 0; padding: 0; display: grid; gap: 6px; }
.row { display: grid; grid-template-columns: auto 1fr; gap: 10px; align-items: start; padding: 9px 12px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--pane); cursor: pointer; }
.row:hover { border-color: var(--line-strong); }
.row.on { border-color: var(--accent); background: var(--sel-bg); }
.row .title { font-weight: 600; }
.row .sub { color: var(--muted); font-size: 12.5px; margin-top: 2px; }
.chips { display: inline-flex; gap: 5px; flex-wrap: wrap; }
.chip { font-size: 11px; padding: 1px 7px; border-radius: 999px; background: var(--code-bg); color: var(--muted); }
.chip.low { background: var(--ok-soft); color: var(--ok-text); }
.chip.medium { background: var(--warn-soft); color: var(--warn-text); }
.chip.high { background: var(--danger-soft); color: var(--danger-text); }
.chip.tone-ok, .chip.st-valid, .chip.st-done { background: var(--ok-soft); color: var(--ok-text); }
.chip.tone-warn, .chip.st-warn { background: var(--warn-soft); color: var(--warn-text); }
.chip.st-doing { background: var(--accent-soft); color: var(--accent); }
.chip.tone-bad, .chip.st-error, .chip.st-blocked { background: var(--danger-soft); color: var(--danger-text); }
.chip.tone-skip, .chip.st-skip, .chip.st-todo { background: var(--code-bg); color: var(--muted); }
/* matrix */
.matrix-wrap { overflow-x: auto; }
.code { overflow-x: auto; }
.matrix { border-collapse: separate; border-spacing: 3px; font-size: 12.5px; margin: 4px 0 0 -3px; }
.matrix th { font-weight: 600; color: var(--muted); font-size: 11.5px; text-align: left; padding: 4px 8px; white-space: nowrap; border-radius: 6px; }
.matrix th.ch, .matrix th.rh { cursor: pointer; }
.matrix th.ch { text-align: center; }
.matrix th[data-node]:hover, .matrix th[data-node].on { background: var(--accent-soft); color: var(--accent); }
.matrix td.cell { width: 34px; height: 30px; border-radius: 7px; text-align: center; font-weight: 700; font-size: 12px; cursor: pointer; }
.matrix td.cell { position: relative; }
.matrix td.cell a.cell-link { position: absolute; top: 1px; right: 1px; width: 13px; height: 13px; line-height: 13px; font-size: 10px; font-weight: 400; border-radius: 4px; text-decoration: none; color: inherit; opacity: .7; }
.matrix td.cell a.cell-link:hover { opacity: 1; background: var(--accent-soft); color: var(--accent); }
.matrix td.cell a.cell-link:focus-visible { opacity: 1; outline: 2px solid var(--accent); outline-offset: 1px; }
.matrix th a.col-q { display: inline-block; margin-left: 5px; min-width: 14px; height: 14px; line-height: 14px; text-align: center; border-radius: 7px; background: var(--accent-fill); color: #fff; font-size: 10px; text-decoration: none; }
.matrix th a.col-q:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.matrix td.valid { background: var(--ok-soft); color: var(--ok-text); }
.matrix td.warn { background: var(--warn-soft); color: var(--warn-text); }
.matrix td.error { background: var(--danger-soft); color: var(--danger-text); }
.matrix td.skip { background: var(--code-bg); color: var(--muted); }
.matrix tr[data-node]:hover th.rh { background: var(--code-bg); }
.matrix tr[data-node].on th.rh { background: var(--accent-soft); color: var(--accent); }
.matrix tr[data-node].on td.cell { box-shadow: 0 0 0 1.5px var(--accent); }
.legend { display: flex; gap: 6px; margin-top: 8px; }
.cells { list-style: none; padding: 0; margin: 6px 0 0; display: grid; gap: 6px; font-size: 13px; }
.cells .hint-line { color: var(--muted); font-size: 12.5px; margin: 2px 0 0 4px; }
`

/** Figures, diagrams, details chips, workflow, trace, precedence, plan and schema blocks. */
export const FIGURE_CSS = /* @__PURE__ */ (() => `\
${REGION_CSS}/* figure */
.fig { margin: 0; padding: 8px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--pane); cursor: pointer; }
.fig:hover { border-color: var(--line-strong); }
.fig.on { border-color: var(--accent); box-shadow: 0 0 0 2px var(--accent-soft); }
.fig img { display: block; max-width: 100%; height: auto; border-radius: var(--radius-sm); }
.fig figcaption { font-size: 12px; color: var(--muted); padding: 8px 4px 2px; }
.fig figcaption a { margin-left: 6px; }
/* diagrams: sequence and flowchart, inline SVG, selection and hover through data-node */
/* wide diagrams break out to the pane width (.left is a size container); assumes a centred, unpadded parent; the expand button sits in the padding above the drawing */
.diagram-bleed { margin-inline: calc(50% - 50cqw); }
.diagram-wrap { width: fit-content; max-width: 100%; margin: 0 auto; overflow-x: auto; padding: 38px 0 2px; display: flex; justify-content: center; }
.diagram { display: block; font: 12px var(--sans); max-width: 100%; height: auto; }
.diagram .part { fill: var(--pane); stroke: var(--line-strong); }
.diagram .part-label { fill: var(--fg); font-weight: 600; font-family: var(--mono); font-size: 11.5px; }
.diagram .lifeline { stroke: var(--line-strong); stroke-dasharray: 4 4; }
.diagram .band { fill: transparent; cursor: pointer; }
.diagram .seq-msg:hover .band { fill: var(--code-bg); }
.diagram .seq-msg.on .band { fill: var(--accent-soft); }
.diagram .arrow { stroke: var(--fg); stroke-width: 1.4; fill: none; }
.diagram .arrow.return { stroke-dasharray: 5 4; stroke: var(--muted); }
.diagram .arrow.emit { stroke: var(--ok); }
.diagram .arrow.error { stroke: var(--danger); stroke-dasharray: 5 4; }
.diagram .arrow.await { stroke: var(--accent); }
.diagram .msg { fill: var(--fg); font-size: 11.5px; }
.diagram .alt { fill: var(--warn-soft); stroke: var(--warn); stroke-dasharray: 3 3; }
.diagram .alt-tag { fill: var(--warn); font: 700 9.5px var(--sans); text-transform: uppercase; }
.diagram .alt-text { fill: var(--fg); font-size: 11px; }
.diagram .mk { fill: var(--fg); } .diagram .mk-open { fill: none; stroke: var(--fg); stroke-width: 1.3; } .diagram .mk-cross { fill: none; stroke: var(--danger); stroke-width: 1.5; }
.diagram .seq-msg.emit .mk-open { stroke: var(--ok); } .diagram .seq-msg.return .mk-open { stroke: var(--muted); }
.diagram .shape { fill: var(--pane); stroke: var(--line-strong); stroke-width: 1.2; }
.diagram .shape-line { stroke: var(--line-strong); }
.diagram .fc-node { cursor: pointer; }
.diagram .fc-node:hover .shape { stroke: var(--fg); }
.diagram .fc-node.on .shape { fill: var(--accent-soft); stroke: var(--accent); stroke-width: 1.6; }
.diagram .fc-node.diamond .shape { fill: var(--warn-soft); stroke: var(--warn); }
.diagram .fc-node.diamond.on .shape { fill: var(--accent-soft); stroke: var(--accent); }
.diagram .fc-node.stadium .shape { fill: var(--ok-soft); stroke: var(--ok); }
.diagram .node-label { fill: var(--fg); font-size: 12px; font-weight: 600; }
.diagram .node-sub { fill: var(--muted); font-size: 10.5px; }
.diagram .edge { stroke: var(--line-strong); stroke-width: 1.3; fill: none; }
.diagram .fc-edge.loop .edge { stroke: var(--warn); } .diagram .fc-edge.skip .edge { stroke: var(--muted); }
.diagram .label-bg { fill: var(--pane); stroke: var(--line); }
.diagram .edge-text { fill: var(--muted); font-size: 10.5px; font-family: var(--mono); }
.mermaid-src { margin-top: 6px; font-size: 12px; color: var(--muted); }
.mermaid-src summary { cursor: pointer; }
.mermaid-src .copy { margin-top: 6px; padding: 1px 8px; font-size: 11px; border-radius: 999px; }
.mermaid-src pre { margin-top: 6px; font: 11.5px/1.5 var(--mono); background: var(--code-bg); padding: 8px 10px; border-radius: var(--radius-sm); overflow-x: auto; }
/* code-flow and workflow details chips */

.chip.kind-branch { background: var(--warn-soft); color: var(--warn-text); }
.chip.kind-error { background: var(--danger-soft); color: var(--danger-text); }
.chip.kind-return, .chip.kind-emit { background: var(--ok-soft); color: var(--ok-text); }
.chip.kind-await, .chip.kind-loop, .chip.kind-call { background: var(--accent-soft); color: var(--accent); }
.edges { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.edge { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; padding: 2px 8px; border: 1px dashed var(--line-strong); border-radius: 999px; color: var(--fg); }
.edge:hover { border-style: solid; text-decoration: none; }
.edge .when { font: 11.5px var(--mono); color: var(--muted); }
.edge .badge { margin: 0; }
/* workflow */
.lanes { margin: 0 0 10px; flex-wrap: wrap; }
.lanes .chip { cursor: pointer; padding: 3px 10px; font-size: 12px; }
.lanes .chip.on { outline: 2px solid var(--accent); }
.chip.lane-0 { background: var(--accent-soft); color: var(--accent); }
.chip.lane-1 { background: rgba(175,82,222,.14); color: var(--lane-1); }
.chip.lane-2 { background: var(--ok-soft); color: var(--ok-text); }
.chip.lane-3 { background: var(--warn-soft); color: var(--warn-text); }
.chip.lane-4 { background: rgba(90,200,250,.18); color: var(--lane-4); }
.chip.lane-5 { background: rgba(255,45,85,.12); color: var(--lane-5); }

.chip.kind-decision { background: var(--warn-soft); color: var(--warn-text); }
.chip.kind-start, .chip.kind-end { background: var(--ok-soft); color: var(--ok-text); }
.chip.kind-wait, .chip.kind-handoff { background: var(--code-bg); color: var(--muted); }
.dur { font-size: 11.5px; color: var(--muted); margin-left: 4px; }
/* trace */
.trace-input { font-size: 13px; margin-bottom: 8px; padding: 8px 12px; background: var(--code-bg); border-radius: var(--radius-sm); }
.trace-input .eyebrow { margin-right: 6px; }

.row.trace-step.skip { border-style: dashed; }
/* precedence */
.ladder .row { grid-template-columns: auto 1fr auto; }
.ladder .first { font-size: 11px; color: var(--muted); white-space: nowrap; }
.examples { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-top: 12px; }
.examples .eyebrow { margin-right: 4px; }
.example { display: inline-flex; align-items: center; gap: 4px; padding: 4px 10px; border: 1px solid var(--line); border-radius: 999px; font-size: 12.5px; cursor: pointer; background: var(--pane); }
.example .arrow { color: var(--muted); }
.example .badge { margin: 0; }
.example:hover { border-color: var(--line-strong); }
.example.on { border-color: var(--accent); background: var(--accent-soft); }
/* plan */
.plan .phase > h2 { cursor: pointer; padding: 4px 8px; margin-left: -8px; border-radius: var(--radius-sm); display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.plan .phase > h2:hover { background: var(--code-bg); }
.plan .phase > h2.on { background: var(--accent-soft); color: var(--accent); }
.plan .ws { margin: 10px 0 10px 14px; }
.plan .ws-title { font-weight: 600; font-size: 13px; cursor: pointer; padding: 3px 8px; margin-left: -8px; border-radius: var(--radius-sm); display: inline-block; }
.plan .ws-title:hover { background: var(--code-bg); }
.plan .ws-title.on { background: var(--accent-soft); color: var(--accent); }
.plan .task.done .title { color: var(--muted); text-decoration: line-through; }

.gate { font-size: 11px; color: var(--warn-text); }

/* Schema cards */
.group { margin: 0 0 18px; }
.group h2 { margin-bottom: 8px; }
.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 8px; }
.card { padding: 11px 13px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--pane); cursor: pointer; }
.card:hover { border-color: var(--line-strong); }
.card.on { border-color: var(--accent); background: var(--sel-bg); }
.card .name { font: 600 13.5px var(--mono); }
.card .purpose { font-size: 12.5px; color: var(--muted); margin: 3px 0 6px; }
.card .meta { font-size: 11.5px; color: var(--muted); }
.rels { margin-top: 8px; font: 12.5px var(--mono); display: grid; gap: 2px; }
.rels .rel { cursor: pointer; padding: 3px 8px; border-radius: var(--radius-sm); }
.rels .rel:hover, .rels .rel.on { background: var(--accent-soft); }
.arrow { color: var(--muted); }

`)()

/** The diff block. */
export const DIFF_CSS = `\
/* diff block: a unified diff, rows tinted by kind, findings marked by numbered badges; token colours are FILE_CSS's */
.udiff { --df-add: rgba(46,160,67,.14); --df-del: rgba(248,81,73,.14); --df-add-n: rgba(46,160,67,.26); --df-del-n: rgba(248,81,73,.26); }
@media screen and (prefers-color-scheme: dark) { :root:not([data-theme="light"]) .udiff { --df-add: rgba(48,209,88,.14); --df-del: rgba(255,105,97,.15); --df-add-n: rgba(48,209,88,.28); --df-del-n: rgba(255,105,97,.28); } }
@media screen { :root[data-theme="dark"] .udiff { --df-add: rgba(48,209,88,.14); --df-del: rgba(255,105,97,.15); --df-add-n: rgba(48,209,88,.28); --df-del-n: rgba(255,105,97,.28); } }
.dsum { font-size: 12.5px; color: var(--muted); margin-bottom: 10px; }
.plus { color: var(--ok-text); } .minus { color: var(--danger-text); }
.dfile { border: 1px solid var(--line-strong); border-radius: var(--radius-sm); margin-bottom: 14px; overflow: hidden; }
.dfile-head { display: flex; align-items: center; gap: 8px; padding: 6px 10px; background: var(--code-bg); font-size: 12.5px; }
.dfile-head code { background: none; padding: 0; word-break: break-all; }
.dcount { margin-left: auto; font: 12px var(--mono); white-space: nowrap; }
.chip.st-added { background: var(--ok-soft); color: var(--ok-text); }
.chip.st-deleted { background: var(--danger-soft); color: var(--danger-text); }
.chip.st-modified { background: var(--code-bg); color: var(--muted); }
.chip.st-renamed { background: var(--accent-soft); color: var(--accent); }
.dhunk { padding: 3px 10px; font: 11.5px var(--mono); color: var(--fg); background: var(--accent-soft); white-space: pre; overflow-x: auto; }
.dnote { padding: 8px 10px; font-size: 12.5px; color: var(--muted); }
.dscroll { overflow-x: auto; }
.dtable { border-collapse: collapse; width: 100%; font: 12px/1.5 var(--mono); }
.dtable td { padding: 0 6px; vertical-align: top; }
.dtable .dn { width: 1%; min-width: 34px; text-align: right; color: var(--muted); user-select: none; white-space: nowrap; }
.dtable .dm { width: 1%; color: var(--muted); user-select: none; }
.dtable .dc { white-space: pre; }
.dtable .dc code { font: inherit; background: none; padding: 0; }
.dtable .db { width: 1%; padding: 0 2px; white-space: nowrap; user-select: none; }
.dtable .db .badge + .badge { margin-left: 2px; }
.dtable tr.add { background: var(--df-add); } .dtable tr.add .dn { background: var(--df-add-n); color: var(--fg); }
.dtable tr.del { background: var(--df-del); } .dtable tr.del .dn { background: var(--df-del-n); color: var(--fg); }
.dtable tr.meta .dc { color: var(--muted); }
.dtable tr.hit .dn { color: var(--fg); }
.dtable tr.hit { box-shadow: inset 3px 0 0 var(--accent); background-image: linear-gradient(var(--accent-soft), var(--accent-soft)); }
.dl { display: grid; grid-template-columns: max-content 1fr; gap: 3px 12px; font-size: 12.5px; }
.dl dt { color: var(--muted); } .dl dd { margin: 0; }
.xref { color: var(--accent); cursor: pointer; }
.xref:hover { text-decoration: underline; }
`

/** The metrics and tradeoffs blocks. Colours come from the theme tokens only. */
export const NUMBERS_CSS = `\
/* metrics */
.mt-cmp { font-size: 12.5px; color: var(--muted); margin: 0 0 8px; }
.mt-tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 8px; }
.mt-tile { position: relative; display: flex; flex-direction: column; gap: 3px; min-width: 0; padding: 11px 13px; border: 1px solid var(--line); border-radius: var(--radius); background: var(--pane); color: var(--fg); font: inherit; text-align: left; cursor: pointer; }
.mt-tile:hover { border-color: var(--line-strong); }
.mt-tile.on { border-color: var(--accent); background: var(--accent-soft); }
.mt-label { font-size: 12.5px; color: var(--muted); font-weight: 600; overflow-wrap: anywhere; }
.mt-value { font-size: 22px; font-weight: 600; letter-spacing: -.01em; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.mt-from { font-size: 11.5px; color: var(--muted); overflow-wrap: anywhere; }
.mt-foot { display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap; margin-top: 3px; }
.mt-delta { font-variant-numeric: tabular-nums; white-space: nowrap; }
.mt-tile .mt-delta { white-space: normal; border-radius: 6px; max-width: 100%; }
.mt-d, .mt-p { white-space: nowrap; }
.mt-tile .mt-d { white-space: normal; overflow-wrap: anywhere; }
.chip.mt-delta.tone-ok { color: var(--ok-text); }
.chip.mt-delta.tone-warn { color: var(--warn-text); }
.chip.mt-delta.tone-bad { color: var(--danger-text); }
.spark { display: block; overflow: visible; }
.spark polyline { fill: none; stroke: var(--accent); stroke-width: 1.5; stroke-linejoin: round; stroke-linecap: round; }
.spark circle { fill: var(--accent); }
.mt-wrap, .to-wrap { overflow-x: auto; position: relative; }
.mt-table, .to-table { border-collapse: collapse; font-size: 12.5px; min-width: 100%; }
.mt-table th, .mt-table td, .to-table th, .to-table td { padding: 6px 10px; border-bottom: 1px solid var(--line); text-align: left; vertical-align: middle; }
.mt-table thead th, .to-table thead th { font-size: 11.5px; color: var(--muted); font-weight: 600; white-space: nowrap; }
.mt-table .num, .to-table .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.mt-table tbody th, .to-table tbody th { font-weight: 600; }
.mt-table tr[data-node], .to-table tr[data-node] { cursor: pointer; }
.mt-table tr[data-node]:hover, .to-table tr[data-node]:hover { background: var(--code-bg); }
.mt-table tr[data-node].on, .to-table tr[data-node].on { background: var(--accent-soft); }
.mt-table tr[data-node].on th, .to-table tr[data-node].on th { color: var(--accent); }
/* tradeoffs */
.to-scale { font-size: 11.5px; color: var(--muted); margin: 8px 0 0; }
.to-table th.to-opt { text-align: center; cursor: pointer; border-radius: 6px 6px 0 0; }
.to-table th.to-opt .chip { display: block; width: max-content; margin: 3px auto 0; }
.to-table th.to-opt .chip.tone-ok { color: var(--ok-text); }
.to-table th.to-opt.to-rec { color: var(--fg); }
.to-table th.to-opt:hover, .to-table th.to-opt.on { background: var(--accent-soft); color: var(--accent); }
.to-table td.to-cell, .to-table .to-total td { text-align: center; }
.to-cell { font-weight: 600; min-width: 44px; }
.to-cell.lv-0 { background: var(--danger-soft); color: var(--danger-text); }
.to-cell.lv-1 { background: var(--warn-soft); color: var(--warn-text); }
.to-cell.lv-2 { background: var(--code-bg); color: var(--fg); }
.to-cell.lv-3 { background: var(--ok-soft); color: var(--ok-text); }
.to-cell.lv-4 { background: var(--ok-soft); color: var(--ok-text); box-shadow: inset 0 0 0 1.5px var(--ok); }
.to-note { color: var(--muted); font-weight: 400; margin-left: 1px; }
.to-total th, .to-total td { border-top: 1.5px solid var(--line-strong); border-bottom: 0; font-weight: 600; }
.to-total td.to-best { color: var(--ok-text); }
.to-total td.to-best::before { content: "★ "; }
`
