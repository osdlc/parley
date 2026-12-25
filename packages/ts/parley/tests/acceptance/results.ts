/**
 * The results page, `alpha-bar-results.json`: a parley document beside the scripts. A grid holds
 * one row per bar row and the smoke run; a prose block per row holds its numbers and details.
 * A write replaces only the rows given and keeps the rest as they were, so a partial run, the
 * authoring eval's `--record` and the cold-reviewer notes (edited by hand) live side by side.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { checkDoc, type ParleyDoc } from '../../src/lib/compose.ts'
import type { RowResult, Status } from './lib.ts'

export const RESULTS_ID = 'alpha-bar-results'
export const RESULTS = join(import.meta.dirname, `${RESULTS_ID}.json`)

/** Every row of the bar, in order, with the title the grid shows. */
export const ROWS: [row: string, title: string][] = [
  ['1', 'No known way to lose an answer'],
  ['2', 'No script runs from content'],
  ['3', 'The server stays up and responsive'],
  ['4', 'An agent writes a valid document from the skill alone'],
  ['5', 'A cold reviewer finishes a review without help'],
  ['7', 'The page says what is true'],
  ['8', 'Keyboard and WCAG AA basics'],
  ['9', 'Installable, with a README that shows a document'],
  ['smoke', 'Firefox and WebKit smoke run of the main review flow'],
]

const STATE: Record<Status, 'valid' | 'error' | 'warn'> = {
  pass: 'valid',
  fail: 'error',
  pending: 'warn',
}
const WORD: Record<Status, string> = { pass: 'Pass', fail: 'Fail', pending: 'Pending' }

const rowId = (row: string) => `row-${row}`
const notesId = (row: string) => `row-${row}-notes`

const INTRO = [
  'The alpha bar from the parley alpha milestone, one row per line, with the Firefox and WebKit smoke run at the end. Each row has a script in `packages/parley/tests/acceptance/`.',
  '**How to rerun.** From `packages/parley`, run `npm run acceptance`. It runs rows 1 to 3, 7 to 9 and the smoke run, prints pass or fail per row, and rewrites this page. `npm run acceptance -- --only 3,9` reruns some rows and keeps the rest. `--runs N` sets how many times row 1 runs in a row; the bar is 50, the default.',
  '**Exit codes.** `npm run acceptance` judges the whole bar from this page, not only the rows it just ran. It exits 0 when every row 1 to 9 and the smoke run passed, 1 when any row failed, and 3 when none failed but some row is still pending (row 4 before its eval is recorded, row 5 until a person runs the cold review). The last line it prints names the rows that are not met.',
  'Rows 4 and 5 are recorded runs. Row 4: see `authoring-eval/README.md`; its checker writes the row with `--record`. Row 5: see `cold-reviewer/README.md`; the notes go into the row 5 block of this page by hand.',
  'Not covered: Windows and deno.',
].join('\n\n')

const PLACEHOLDER: Record<string, RowResult> = {
  '4': {
    row: '4',
    title: ROWS[3]![1],
    status: 'pending',
    summary:
      'Not run yet: a fresh agent writes the three briefed documents, then the checker records the result.',
    details: [],
    seconds: 0,
  },
  '5': {
    row: '5',
    title: ROWS[4]![1],
    status: 'pending',
    summary: 'Not run yet: a person new to parley does the five tasks in cold-reviewer/script.md.',
    details: [],
    seconds: 0,
  },
}

type Cell = { row: string; column: string; state: string; reason?: string }
type Block = { id: string; type: string; title?: string; text?: string; cells?: Cell[] }

function notesText(r: RowResult): string {
  const lines = [`**${WORD[r.status]}.** ${r.summary}`]
  if (r.details.length)
    lines.push(
      r.details
        .map((d) => `${d.startsWith(' ') ? '  ' : ''}- ${d.replace(/\s+/g, ' ').trim()}`)
        .join('\n'),
    )
  return lines.join('\n\n')
}

/** The results page with `results` laid over the page on disk (or the placeholders). */
export function resultsDoc(results: RowResult[], onDisk?: ParleyDoc): ParleyDoc {
  const old = (onDisk?.blocks ?? []) as Block[]
  const oldCells = new Map((old.find((b) => b.id === 'bar')?.cells ?? []).map((c) => [c.row, c]))
  const oldNotes = new Map(old.filter((b) => b.type === 'prose').map((b) => [b.id, b]))
  const given = new Map(results.map((r) => [r.row, r]))

  const cells: Cell[] = []
  const notes: Block[] = []
  for (const [row, title] of ROWS) {
    const r = given.get(row)
    const cell = r
      ? {
          row: rowId(row),
          column: 'result',
          state: STATE[r.status],
          ...(r.status === 'pass' ? {} : { reason: r.summary }),
        }
      : (oldCells.get(rowId(row)) ??
        (PLACEHOLDER[row] && {
          row: rowId(row),
          column: 'result',
          state: 'warn',
          reason: PLACEHOLDER[row].summary,
        }))
    if (cell) cells.push(cell)
    const prior = oldNotes.get(notesId(row))
    const text = r
      ? notesText(r)
      : (prior?.text ?? (PLACEHOLDER[row] ? notesText(PLACEHOLDER[row]) : 'Not run yet.'))
    notes.push({
      id: notesId(row),
      type: 'prose',
      title: row === 'smoke' ? title : `Row ${row}: ${title}`,
      text,
    })
  }
  return {
    id: RESULTS_ID,
    title: 'Parley alpha bar results',
    summary: 'Each row of the alpha bar, whether it passed, and the numbers behind it.',
    created: onDisk?.created ?? '2026-10-18',
    blocks: [
      { id: 'intro', type: 'prose', text: INTRO },
      {
        id: 'bar',
        type: 'matrix',
        title: 'The bar',
        rowsTitle: 'Row',
        rows: ROWS.map(([row, title]) => ({
          id: rowId(row),
          title: row === 'smoke' ? 'Smoke' : `${row}. ${title}`,
          ...(row === 'smoke' ? { detail: title } : {}),
        })),
        columns: [{ id: 'result', title: 'Result' }],
        cells,
      },
      ...notes,
    ],
  } as ParleyDoc
}

/** Lays `results` over the page on disk, checks it, and writes it formatted. */
export async function writeResults(results: RowResult[]): Promise<void> {
  const onDisk = existsSync(RESULTS)
    ? (JSON.parse(readFileSync(RESULTS, 'utf8')) as ParleyDoc)
    : undefined
  const doc = resultsDoc(results, onDisk)
  const problems = checkDoc(doc, RESULTS_ID)
  if (problems.length) throw new Error(`the results page fails check:\n${problems.join('\n')}`)
  writeFileSync(RESULTS, await formatted(JSON.stringify(doc, null, 2), RESULTS))
}

// A variable specifier: prettier is the monorepo root's dev dependency, not this package's.
const PRETTIER = 'prettier'

/** `text` as `prettier --write` would leave it, so `format:check` passes on the written page. */
async function formatted(text: string, file: string): Promise<string> {
  type Prettier = {
    format(t: string, o: Record<string, unknown>): Promise<string>
    resolveConfig(f: string): Promise<Record<string, unknown> | null>
  }
  try {
    const p = (await import(PRETTIER)) as Prettier
    return await p.format(text, { ...(await p.resolveConfig(file)), filepath: file })
  } catch {
    return `${text}\n`
  }
}

/** Each bar row's status as the page records it: a green cell is a pass, red a fail, otherwise pending. */
export function pageStatuses(doc: ParleyDoc): Map<string, Status> {
  const cells = ((doc.blocks as Block[]).find((b) => b.id === 'bar')?.cells ?? []) as Cell[]
  const byRow = new Map(cells.map((c) => [c.row, c.state]))
  return new Map(
    ROWS.map(([row]) => {
      const state = byRow.get(rowId(row))
      return [row, state === 'valid' ? 'pass' : state === 'error' ? 'fail' : 'pending'] as const
    }),
  )
}

/** Reads the results page on disk and returns each row's status. */
export function readPageStatuses(): Map<string, Status> {
  return pageStatuses(JSON.parse(readFileSync(RESULTS, 'utf8')) as ParleyDoc)
}
