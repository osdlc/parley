/**
 * The block types a parley document is composed from. Each is small and
 * reusable; a page is any list of them. `blocks/index.ts` maps a type to its
 * renderer and checker.
 *
 * Anchors are W3C Web Annotation selectors. Prefer the quote form: agents are
 * reliable at quoting a fragment and unreliable at counting characters.
 */
import type { CellValue, DataCell, DataColumn, DataSet, Tone } from '../lib/data.ts'
import type { Media, Node, Question, Region } from '../lib/doc.ts'

export interface BlockBase extends Node {
  type: string
  /** Optional heading above the block on the left. */
  title?: string
}

// ---------------------------------------------------------------- prose

/** A few paragraphs: a plan summary, a motivation, a caveat. One node. */
export interface ProseBlock extends BlockBase {
  type: 'prose'
  text: string
  /** Shows the text as a callout (`note`, `tip`, `warn`, `danger`) or a quotation (`quote`). */
  tone?: ProseTone
  /** Who or what a `quote` is from. */
  cite?: string
}

export type ProseTone = 'note' | 'tip' | 'warn' | 'danger' | 'quote'

// ---------------------------------------------------------------- heading

/**
 * A heading that starts a section. The blocks after it belong to the section until the next heading
 * at the same or a higher level (a smaller number), so sections nest. One item.
 */
export interface HeadingBlock extends BlockBase {
  type: 'heading'
  /** 1 (default) for a top section, 2 and 3 for sections inside it. */
  level?: 1 | 2 | 3
}

// ---------------------------------------------------------------- code

/** A short piece of code shown exactly as written: a signature, a doc comment, a usage example. One node. */
export interface CodeBlock extends BlockBase {
  type: 'code'
  code: string
  /** A short language name such as `ts`; it picks the colours. */
  language?: string
  /** Prose under the listing. */
  caption?: string
}

// ---------------------------------------------------------------- annotated-text

/**
 * Where a step lives in the text: a W3C Web Annotation selector. A quote
 * selector names the exact text, with `prefix` and `suffix` (the text just
 * before and after) when the quote appears more than once. A position
 * selector gives offsets in UTF-16 code units (JavaScript string indexes), end
 * exclusive; an emoji counts as two, and a range may not split one.
 */
export interface TextQuoteSelector {
  type: 'TextQuoteSelector'
  exact: string
  prefix?: string
  suffix?: string
}

export interface TextPositionSelector {
  type: 'TextPositionSelector'
  start: number
  end: number
}

export type Anchor = TextQuoteSelector | TextPositionSelector

export interface Ref {
  table: string
  column: string
}

export interface Step extends Node {
  title: string
  anchor: Anchor
  /** One line for the step list. */
  summary: string
  /** Paragraphs folded under the step in the reading. */
  detail: string
  touches?: (Ref | string)[]
  cost?: { rows?: number; detail?: string }
  warnings?: string[]
  /** The anchored text is copied from `source` (one repo file with a range); `check` compares them. */
  verbatim?: boolean
}

/**
 * Any text with numbered steps anchored into it: a SQL query, a function, a
 * config file. Steps may nest; their folds follow the text in the order given.
 */
export interface AnnotatedTextBlock extends BlockBase {
  type: 'annotated-text'
  /** Drives keyword tinting: sql, ts, js, py, rust and go. */
  language?: string
  text: string
  steps: Step[]
}

// ---------------------------------------------------------------- schema

/** A column's id is optional: it defaults to `<table id>.<name>`. */
export interface Column extends Omit<Node, 'id'> {
  id?: string
  name: string
  type: string
  nullable?: boolean
  /** Shown as written; a number or boolean prints as itself. */
  default?: string | number | boolean
  pk?: boolean
  references?: Ref
  flags?: ('unique' | 'indexed' | 'generated')[]
  purpose?: string
}

export interface Index extends Omit<Node, 'id'> {
  id?: string
  name: string
  columns: string[]
  unique?: boolean
  where?: string
  purpose?: string
}

export interface Table extends Node {
  name: string
  schema?: string
  purpose: string
  columns: Column[]
  primaryKey?: string[]
  indexes?: Index[]
  rows?: number
  notes?: string[]
}

export interface Relation extends Node {
  from: Ref
  to: Ref
  cardinality: '1-1' | '1-n' | 'n-n'
  detail?: string
}

export interface TableGroup extends Node {
  title: string
  tables: string[]
}

/** Tables, their columns, keys and indexes, grouped by domain. One section per table. */
export interface SchemaBlock extends BlockBase {
  type: 'schema'
  dialect?: string
  tables: Table[]
  /** Omit to derive from column `references`. */
  relations?: Relation[]
  groups?: TableGroup[]
}

// ---------------------------------------------------------------- operations

export interface Operation extends Node {
  /** A short category, e.g. add-column, backfill, drop-table, deploy. */
  kind: string
  /** What it acts on, e.g. a table and column. */
  target?: string
  title: string
  /** The statement or command. */
  code?: string
  before?: string
  after?: string
  detail: string
  risk: 'low' | 'medium' | 'high'
  locks?: string
  reversible: boolean
  rollback?: string
  warnings?: string[]
}

export interface Phase extends Node {
  title: string
  detail?: string
  ops: string[]
}

/** Ordered operations with risk, locks and rollback, optionally grouped into phases. */
export interface OperationsBlock extends BlockBase {
  type: 'operations'
  language?: string
  operations: Operation[]
  phases?: Phase[]
}

// ---------------------------------------------------------------- matrix

export type CellState = 'valid' | 'warn' | 'error' | 'skip'

export interface MatrixAxis extends Node {
  title: string
  detail?: string
}

export interface MatrixCell {
  row: string
  column: string
  state: CellState
  /** Why the cell has that state. */
  reason?: string
  /** What to do instead, for a warn or error. */
  hint?: string
  /** A link the reader can click, such as a PR: `http(s):`, `mailto:`, a `#anchor` or a repo path. */
  href?: string
}

/**
 * Rows by columns, every cell valid, warn, error or skip: a lookup grid such as
 * which tools work with which model families. One node per row. A column is a
 * node too, but has no section: a question about it shows under the first row.
 */
export interface MatrixBlock extends BlockBase {
  type: 'matrix'
  rowsTitle?: string
  columnsTitle?: string
  rows: MatrixAxis[]
  columns: MatrixAxis[]
  /** Omit for a matrix whose every cell takes `default`. */
  cells?: MatrixCell[]
  /** State of any cell not listed. Default: skip. */
  default?: CellState
}

// ---------------------------------------------------------------- trace

export interface TraceStep extends Node {
  title: string
  /** chosen, skip, cooling, author, error, or the domain's own word. */
  outcome: string
  /** One line: why this outcome. */
  reason: string
  detail?: string
}

/**
 * One request walked through ordered candidates, each with an outcome and a
 * reason. One node per step; `chosen` marks where the walk ended.
 */
export interface TraceBlock extends BlockBase {
  type: 'trace'
  /** The request being resolved, in a line. */
  input?: string
  steps: TraceStep[]
  /** How to colour an outcome word. Unlisted words: chosen and ok are good; error and fail bad; cooling and warn warn; the rest skip. */
  outcomes?: Record<string, 'ok' | 'warn' | 'bad' | 'skip'>
}

// ---------------------------------------------------------------- precedence

export interface Rung extends Node {
  title: string
  detail?: string
}

export interface PrecedenceExample extends Node {
  title: string
  /** The rung this example stops at. */
  matches: string
  /** Why it stops there. */
  reason?: string
}

/** An ordered list where the first match wins, with examples showing which rung each one hits. One node per rung and per example. */
export interface PrecedenceBlock extends BlockBase {
  type: 'precedence'
  rungs: Rung[]
  examples?: PrecedenceExample[]
}

// ---------------------------------------------------------------- plan

export type PlanStatus = 'todo' | 'doing' | 'done' | 'blocked'

export interface PlanTask extends Node {
  title: string
  status?: PlanStatus
  milestone?: string
  /** What must be true before it starts. */
  gate?: string
  detail?: string
}

export interface Workstream extends Node {
  title: string
  detail?: string
  tasks: PlanTask[]
}

export interface PlanPhase extends Node {
  title: string
  detail?: string
  gate?: string
  milestone?: string
  status?: PlanStatus
  workstreams: Workstream[]
}

/** Phases, workstreams and tasks, each with its gate, milestone and status. One node per phase, workstream and task. */
export interface PlanBlock extends BlockBase {
  type: 'plan'
  phases: PlanPhase[]
}

// ---------------------------------------------------------------- checklist

export type ChecklistState = 'todo' | 'doing' | 'done' | 'blocked' | 'skip'

export interface ChecklistItem extends Node {
  title: string
  /** Default todo. */
  state?: ChecklistState
  /** How much it counts in a group's share. Above 0. Default 1. */
  weight?: number
  owner?: string
  /** What shows it holds: a test, a file, a command. */
  evidence?: string
  /** A link to the evidence: a web link, a repo path or a #anchor. */
  href?: string
  detail?: string
}

export interface ChecklistGroup extends Node {
  title: string
  items: ChecklistItem[]
  /** A date, `YYYY-MM-DD`. */
  target?: string
}

/**
 * Items with a state: acceptance criteria and checklists. With `groups`, each group shows the
 * weighted share of its items that are done, as a bar, and the block shows a total. One node per
 * group and per item.
 */
export interface ChecklistBlock extends BlockBase {
  type: 'checklist'
  /** A flat list. Give `items` or `groups`, not both. */
  items?: ChecklistItem[]
  groups?: ChecklistGroup[]
  /**
   * `list` shows the items; `progress` shows only a bar per group; `board` shows a column per
   * state (todo, doing, blocked, done) with skipped items folded below. Default list.
   */
  layout?: 'list' | 'progress' | 'board'
}

// ---------------------------------------------------------------- code-flow

export interface FlowEdge {
  /** The step this one goes to. */
  to: string
  /** The condition, e.g. `order is null`. */
  when?: string
}

export interface FlowStep extends Node {
  title: string
  /** The function, handler or symbol this step runs in. */
  symbol?: string
  kind?: 'call' | 'branch' | 'loop' | 'await' | 'return' | 'emit' | 'error'
  /** Call depth for indentation: 0 at the entry, 1 inside what it called, and so on. */
  depth?: number
  /** The lines that matter at this step; `source` says where they live. */
  code?: string
  summary: string
  detail?: string
  /** Where control goes next when not simply the next step. */
  next?: FlowEdge[]
  warnings?: string[]
}

/**
 * One path through code, across functions and files: each step a few lines
 * with where they live, in the order they run, with branches named. One node
 * per step.
 */
export interface CodeFlowBlock extends BlockBase {
  type: 'code-flow'
  language?: string
  /** What starts the flow, e.g. `POST /orders/:id/ship`. */
  entry?: string
  steps: FlowStep[]
}

// ---------------------------------------------------------------- workflow

/** Who or what does a step: a role, a team, a system. */
export interface Lane extends Node {
  title: string
  detail?: string
}

export interface WorkflowStep extends Node {
  title: string
  lane: string
  kind?: 'start' | 'action' | 'decision' | 'wait' | 'handoff' | 'end'
  summary: string
  detail?: string
  /** Where it goes next when not simply the next step; a decision names every branch. */
  next?: FlowEdge[]
  /** How long it usually takes or may take, e.g. `≤ 1 day`. */
  duration?: string
  /** What the step produces, e.g. a PR, a ticket, an approval. */
  artifacts?: string[]
  warnings?: string[]
}

/**
 * A standard process: steps in order, each in a lane (who does it), with
 * decisions and hand-offs named. One node per step and per lane.
 */
export interface WorkflowBlock extends BlockBase {
  type: 'workflow'
  /** What starts it, e.g. `a PR is opened`. */
  trigger?: string
  lanes: Lane[]
  steps: WorkflowStep[]
}

// ---------------------------------------------------------------- diff

export interface DiffFinding extends Node {
  title: string
  /** File path as it appears in the diff (the new path; the old path for a deleted file). */
  file: string
  /** 1-based line on `side`; with `endLine`, the first line of a range. GitHub review comments use the same numbers (side new = RIGHT, old = LEFT). */
  line: number
  endLine?: number
  /** Which version the line numbers count in. Default new. */
  side?: 'new' | 'old'
  /** The reviewer's scale, e.g. violation, tension, drift, or blocker, major, minor, nit. */
  severity?: string
  /** What the finding is about, e.g. naming, tests. */
  category?: string
  summary: string
  detail?: string
  /** Replacement for the anchored lines. */
  suggestion?: string
  warnings?: string[]
}

/** A unified diff with findings anchored to its lines: one section per finding; the reading column shows every file and hunk with the findings marked. */
export interface DiffBlock extends BlockBase {
  type: 'diff'
  /** Unified diff text, as `git diff` or `gh pr diff` prints it. */
  diff: string
  /** The commit or ref the diff starts from, e.g. `main`; old-side line links point at it. */
  base?: string
  /** The commit or ref the diff ends at; new-side line links point at it, else at `repo.commit`. */
  head?: string
  /** The pull request the diff is from; line links then open its file diff. */
  pr?: number
  findings: DiffFinding[]
  /** How to colour a severity word. Unlisted: violation, blocker, critical, high, error are bad; tension, major, medium, warning warn; praise, good ok; the rest skip. */
  severities?: Record<string, 'bad' | 'warn' | 'skip' | 'ok'>
}

// ---------------------------------------------------------------- metrics

/** Which way a measure should move: `none` when neither way is better. */
export type Better = 'lower' | 'higher' | 'none'

/** A column of values, e.g. `main` and the PR. Its id keys `values` and `compare`; it is not an item. */
export interface MetricColumn {
  id: string
  title: string
}

export interface Measure extends Node {
  title: string
  /** e.g. `ms`, `KB`, `%`. */
  unit?: string
  /** Default none. */
  better?: Better
  /** Column id to number. Shown in exponent form below 1e-6 or at or above 1e21 in size. */
  values: Record<string, number>
  /**
   * How far the change may go the wrong way, in percent of the first compared value's size (also
   * for a `%` measure). With none, any wrong-way change warns.
   */
  threshold?: { warn?: number; bad?: number }
  /** Earlier values, oldest first, drawn as a sparkline. */
  trend?: number[]
  detail?: string
}

/**
 * Named measures with a value per column, the change between two of them, and which way is
 * better: perf deltas, bundle size, query cost, test counts. One node per measure.
 */
export interface MetricsBlock extends BlockBase {
  type: 'metrics'
  columns: MetricColumn[]
  /** The two column ids the change runs between, from and to. Default the first and last. */
  compare?: string[]
  measures: Measure[]
  /** `auto` draws tiles for up to 6 measures and two columns, else a table. Default auto. */
  layout?: 'auto' | 'tiles' | 'table'
}

// ---------------------------------------------------------------- table

export interface RowGroup extends Node {
  title: string
  /** Row ids, in the order shown. */
  rows: string[]
}

/**
 * Facts in rows and typed columns (lib/data.ts): test results, CI jobs, coverage, endpoints,
 * dependency changes, a risk register. One item per row and per group; each cell is an item
 * `<row id>.<column id>`. Rows show in the order written, or in `sort` order.
 */
export interface TableBlock extends BlockBase, DataSet {
  type: 'table'
  /** A state column whose word counts show above the table. */
  tally?: string
  /** Every row in exactly one group. */
  groups?: RowGroup[]
  /** `table`, or `fields`: each row as label and value pairs. Default table. */
  layout?: 'table' | 'fields'
}

// ---------------------------------------------------------------- timeline

/** One dated event. `at` is `YYYY-MM-DD` or an ISO date-time. */
export interface TimelineEvent extends Node {
  title: string
  at: string
  /** When it ended; not before `at`. */
  end?: string
  /** Who or what acted: a person or a system. With `lanes` on the block, one of them. */
  lane?: string
  /** A heading to list the event under, for example a version. Without groups, events list by day. */
  group?: string
  /** A word for what kind of event it is, for example `added` or `fixed`; `kinds` maps it to a tone. */
  kind?: string
  tone?: Tone
  /** A short code beside the title, for example a commit sha. */
  label?: string
  summary?: string
  detail?: string
  href?: string
}

/**
 * Dated events as a list, in time order: an incident, a changelog, a commit list. Events list
 * under their `group`, or under their day. One node per event.
 */
export interface TimelineBlock extends BlockBase {
  type: 'timeline'
  events: TimelineEvent[]
  /** The lane names, in order. When given, each event's `lane` is one of them. */
  lanes?: string[]
  /** Tones for the `kind` words. */
  kinds?: Record<string, Tone>
}

// ---------------------------------------------------------------- tree

/** One node of a tree. `parent` names another node; a node with none is a root. */
export interface TreeNode extends Node {
  title: string
  parent?: string
  /** A word shown as a chip, for example `added`; `states` on the block maps it to a tone. */
  state?: string
  /** Values by column id (the block's `columns`). */
  cells?: Record<string, CellValue | DataCell>
  detail?: string
  href?: string
}

/**
 * An indented tree with measure columns: a file tree, a bundle tree, a query plan. One item per
 * node. A node with children folds open and closed.
 */
export interface TreeBlock extends BlockBase {
  type: 'tree'
  nodes: TreeNode[]
  columns?: DataColumn[]
  /** Tones for the `state` words, beside the built-in ones. */
  states?: DataSet['states']
  /** A numeric column drawn as an in-row bar, scaled to its largest value. */
  bar?: string
  /** How many levels start open: nodes less deep than this show their children. Default all. */
  open?: number
}

// ---------------------------------------------------------------- chart

export interface ChartLine extends Node {
  title: string
  /** The value the line crosses at. */
  at: number
}

export interface ChartBand extends Node {
  title: string
  from: number
  to: number
}

/**
 * Bar, line, area or point marks over the rows of a data set (lib/data.ts): the chart's own
 * `columns` and `rows`, or the table named by `data`. `x` is the category column and `y` the series
 * columns. Each plotted value is an item `<chart id>.<row id>.<column id>`.
 */
export interface ChartBlock extends BlockBase, Partial<DataSet> {
  type: 'chart'
  mark: 'bar' | 'line' | 'area' | 'point'
  x: string
  y: string[]
  /** The id of a table block whose columns and rows to draw. */
  data?: string
  /** Stack the series (bar and area). */
  stack?: boolean
  /** Draw bars from the left (bar only). */
  horizontal?: boolean
  /** Shaded ranges on the value axis. */
  bands?: ChartBand[]
  /** Threshold lines on the value axis. */
  lines?: ChartLine[]
  /** Most points (rows times series) `check` allows. Default 240. */
  maxPoints?: number
}

// ---------------------------------------------------------------- tradeoffs

export interface Criterion extends Node {
  title: string
  /** How much it counts in the total. Default 1. */
  weight?: number
  detail?: string
}

export interface Score {
  criterion: string
  option: string
  score: number
  /** Why this score. */
  reason?: string
}

/**
 * A weighted decision matrix: a question's options scored against criteria, with a weighted
 * total per option. One node per criterion, and one per option column, keyed `<block id>.<option id>`.
 */
export interface TradeoffsBlock extends BlockBase {
  type: 'tradeoffs'
  /** The id of the single or multi question whose options are the columns. */
  question: string
  /** Default 1 to 5, higher is better. */
  scale?: { min: number; max: number; better?: 'higher' | 'lower' }
  criteria: Criterion[]
  scores: Score[]
}

// ---------------------------------------------------------------- figure

/**
 * One image with a caption: a mockup, a screenshot, a chart. `src` takes the
 * same form as a shot: `x/<file>` for one in the `x/` folder beside the
 * document, or a path from the repository root (served by the server's `/f/`).
 * `check` tests that the file exists. One node.
 */
export interface FigureBlock extends BlockBase {
  type: 'figure'
  src: string
  alt: string
  caption?: string
  /** Paragraphs folded under the image: what to look at, why it is proposed. */
  detail?: string
  /** An http(s) page to open for the live version, e.g. the mockup the image was taken from. */
  href?: string
  /** Boxes marked on the image; each is a node `<figure id>.<region id>` a reviewer comments on. */
  regions?: Region[]
}

// ---------------------------------------------------------------- steps

/** One frame of a `steps` block: an image or a short video, with its own caption and regions. */
export interface StepsFrame extends Node {
  /** Lower case letters, digits and dashes; no dot. The frame's node is `<block id>.<frame id>`. */
  id: string
  /** `x/<file>` or a repo path, an image or a webm or mp4 video. */
  src: string
  alt: string
  caption?: string
  /** Paragraphs folded under the block in the reading: what to look at in this frame. */
  detail?: string
  /** Boxes marked on an image; each is a node `<block id>.<frame id>.<region id>`. Not on a video. */
  regions?: Region[]
}

/** A slide show of images or short videos, one frame at a time. */
export interface StepsBlock extends BlockBase {
  type: 'steps'
  frames: StepsFrame[]
  /** One line under the slide show. */
  caption?: string
  /** Paragraphs folded under the block in the reading. */
  detail?: string
}

// ---------------------------------------------------------------- finding

export type FindingSeverity = 'blocker' | 'should' | 'nice'
export type FindingStatus = 'open' | 'fixed' | 'wontfix'

/**
 * One piece of evidence under a finding: an image or a video (`src`, `alt`), or a frame sequence
 * (`frames`, as in a `steps` block). The node is `<block id>.<evidence id>`.
 */
export interface FindingEvidence extends Node {
  /** Lower case letters, digits and dashes; no dot. */
  id: string
  /** `x/<file>` or a repo path, an image or a webm or mp4 video. Not with `frames`. */
  src?: string
  alt?: string
  caption?: string
  /** Boxes marked on an image; each is a node `<block id>.<evidence id>.<region id>`. Not on a video. */
  regions?: Region[]
  /** At least 2 frames; each is a node `<block id>.<evidence id>.<frame id>`. Not with `src`. */
  frames?: StepsFrame[]
}

/** One audit finding: what is wrong, how bad, where, the fix and the evidence. */
export interface FindingBlock extends BlockBase {
  type: 'finding'
  /** A short label, unique among the document's findings: `UX-12`. */
  ref: string
  /** One line. */
  summary: string
  severity: FindingSeverity
  /** `open` when missing. */
  status?: FindingStatus
  /** Where in the product: a screen, a flow, a component. */
  area?: string
  problem?: string
  fix?: string
  /** Repo paths, each with an optional `:line`. */
  refs?: string[]
  evidence?: FindingEvidence[]
}

// ---------------------------------------------------------------- story

/**
 * Live Storybook stories and screenshots side by side: the UI being discussed, as it runs. One
 * node; its detail folds under it. Questions and options carry the same media.
 */
export interface StoryBlock extends BlockBase, Media {
  type: 'story'
  /** One line under the frames. */
  caption?: string
  /** Paragraphs folded under the block: what to look at. */
  detail?: string
}

// ---------------------------------------------------------------- question

/**
 * One or more questions placed in the centre column at this point in the reading, so a decision
 * sits next to the thing it is about. Questions that belong beside one node go in the document's
 * `questions` with `about` instead, and that node's Threads section links to them.
 */
export interface QuestionBlock extends BlockBase {
  type: 'question'
  questions: Question[]
}

/** A block of a document: one of the built-in types, told apart by `type`. */
export type Block =
  | ProseBlock
  | HeadingBlock
  | CodeBlock
  | QuestionBlock
  | FigureBlock
  | StoryBlock
  | StepsBlock
  | FindingBlock
  | AnnotatedTextBlock
  | SchemaBlock
  | OperationsBlock
  | MatrixBlock
  | TraceBlock
  | PrecedenceBlock
  | PlanBlock
  | ChecklistBlock
  | CodeFlowBlock
  | WorkflowBlock
  | DiffBlock
  | MetricsBlock
  | TableBlock
  | ChartBlock
  | TimelineBlock
  | TreeBlock
  | TradeoffsBlock
