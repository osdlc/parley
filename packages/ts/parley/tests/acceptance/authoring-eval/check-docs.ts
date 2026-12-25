/**
 * Row 4's checker: `npx tsx --conditions=bun tests/acceptance/authoring-eval/check-docs.ts <folder> [--record]`.
 *
 * `<folder>` holds one subfolder per brief (`block-heavy`, `narrative`, `mixed`). `parley check`
 * wants a document's id to equal its file name, so every attempt keeps the file name `<id>.json`
 * and the attempts differ by folder: `attempt-1/<id>.json` first, then `attempt-2/<id>.json` only
 * if `check` failed on the first, and the last one copied to `<id>.json`, the id the brief names.
 * For each brief the checker verifies:
 *
 * - `attempt-1/<id>.json` exists. When `attempt-2/<id>.json` exists, the first failed `check` and
 *   the second passes. When it does not, the first passes;
 * - `<id>.json` has the same bytes as the last attempt, and passes `parley check`;
 * - there is no third attempt and no other file or folder;
 * - `check` never crashes on any file: it exits 0 or 1 and prints no stack trace;
 * - a document that passes `check` renders: `parley render` writes a page;
 * - the narrative brief's document is one `prose` block and nothing else, at least 2,500
 *   characters; the block-heavy brief's uses at least three block types and has a question; the
 *   mixed brief's uses at least two block types and has a question.
 *
 * The checker sees files, not the agent's commands. A run of `check` the agent did not save as an
 * attempt cannot be seen; the brief's instructions are what keep the attempts honest.
 *
 * It prints a line per brief and exits 1 when any fails; the output of a failed `check` goes to the
 * console only. `--record` also writes row 4 of the results page, with one line per brief.
 */
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import type { ParleyDoc } from '../../../src/lib/compose.ts'
import { CLI, node, type RowResult, timed } from '../lib.ts'
import { writeResults } from '../results.ts'

/** Each brief, and the document id it asks for. */
export const BRIEFS = {
  'block-heavy': 'orders-status-column',
  narrative: 'why-we-stream-exports',
  mixed: 'search-cache-pr',
} as const
const ATTEMPTS = ['attempt-1', 'attempt-2'] as const
const NARRATIVE_MIN = 2500
const STACK = /\n\s+at .+:\d+:\d+/

export interface BriefResult {
  brief: string
  ok: boolean
  /** One line for the results page. */
  line: string
  /** The output behind a failure, for the console only. */
  output?: string
}

async function cli(argv: string[], cwd: string) {
  return node.run([...CLI, ...argv], { cwd, timeoutMs: 60_000 })
}

const crashed = (r: { exitCode: number; stderr: string; stdout: string }) =>
  (r.exitCode !== 0 && r.exitCode !== 1) || STACK.test(r.stderr) || STACK.test(r.stdout)

const hasQuestion = (doc: ParleyDoc, blocks: { questions?: unknown[] }[]) =>
  (doc.questions ?? []).length > 0 || blocks.some((b) => b.questions?.length)

/** What is wrong with the document's shape for its brief, or nothing. */
function shapeProblem(brief: string, doc: ParleyDoc): string | undefined {
  const blocks = doc.blocks as { type: string; text?: string; questions?: unknown[] }[]
  if (brief === 'narrative') {
    const [only] = blocks
    if (blocks.length !== 1 || only?.type !== 'prose') return 'is not one prose block'
    if ((doc.questions ?? []).length) return 'has questions'
    if ((only.text ?? '').length < NARRATIVE_MIN) return `is under ${NARRATIVE_MIN} characters`
  }
  if (brief === 'block-heavy') {
    if (new Set(blocks.map((b) => b.type)).size < 3) return 'uses fewer than three block types'
    if (!hasQuestion(doc, blocks)) return 'has no question'
  }
  if (brief === 'mixed') {
    if (new Set(blocks.map((b) => b.type)).size < 2) return 'uses fewer than two block types'
    if (!hasQuestion(doc, blocks)) return 'has no question'
  }
  return undefined
}

export async function checkBrief(folder: string, brief: keyof typeof BRIEFS): Promise<BriefResult> {
  const dir = join(folder, brief)
  const bad = (why: string, output?: string): BriefResult => ({
    brief,
    ok: false,
    line: `${brief}: ${why}`,
    ...(output ? { output } : {}),
  })
  if (!existsSync(dir)) return bad(`no folder ${dir}`)
  const id = BRIEFS[brief]
  const final = `${id}.json`
  const allowed = new Set<string>([final, ...ATTEMPTS])
  const stray = readdirSync(dir).filter((f) => !allowed.has(f))
  if (stray.length)
    return bad(
      `unexpected ${stray.join(', ')}; the brief allows ${final}, attempt-1/ and attempt-2/ only`,
    )
  const files: string[] = []
  for (const a of ATTEMPTS) {
    if (!existsSync(join(dir, a))) continue
    const inside = readdirSync(join(dir, a))
    if (inside.some((f) => f !== final))
      return bad(`${a}/ holds ${inside.join(', ')}; it must hold only ${final}`)
    if (!inside.length) return bad(`${a}/ is empty`)
    files.push(`${a}/${final}`)
  }
  if (!existsSync(join(dir, final))) return bad(`the brief asks for ${final}, which is missing`)
  if (!files.includes(`attempt-1/${final}`))
    return bad(`attempt-1/${final} is missing; the agent must save its first attempt there`)
  const [first] = files as [string, ...string[]]
  const second = files[1]
  const firstResult = await cli(['check', basename(first)], join(dir, 'attempt-1'))
  if (second) {
    if (firstResult.exitCode === 0)
      return bad(
        `${second} exists but ${first} passed check, so there was no reason for a second run`,
      )
  } else if (firstResult.exitCode !== 0) {
    return bad(
      `${first} fails check and there is no attempt-2`,
      (firstResult.stdout + firstResult.stderr).trim(),
    )
  }
  const last = second ?? first
  if (readFileSync(join(dir, last), 'utf8') !== readFileSync(join(dir, final), 'utf8'))
    return bad(`${final} is not the same as the last attempt, ${last}`)
  const runs = second ? 2 : 1

  for (const f of [...files, final]) {
    const r = await cli(['check', basename(f)], join(dir, dirname(f)))
    if (crashed(r)) return bad(`check crashed on ${f} (exit ${r.exitCode})`, r.stderr.trim())
    if ((f === last || f === final) && r.exitCode !== 0)
      return bad(`${f} fails check on run ${runs}`, (r.stdout + r.stderr).trim())
  }

  const out = mkdtempSync(join(tmpdir(), 'parley-acceptance-render-'))
  try {
    const html = join(out, 'page.html')
    const r = await cli(['render', final, '-o', html], dir)
    if (
      r.exitCode !== 0 ||
      !existsSync(html) ||
      !readFileSync(html, 'utf8').startsWith('<!doctype html>')
    )
      return bad(`${final} passes check but does not render: ${r.stderr.slice(0, 500)}`)
  } finally {
    rmSync(out, { recursive: true, force: true })
  }

  const doc = JSON.parse(readFileSync(join(dir, final), 'utf8')) as ParleyDoc
  const shape = shapeProblem(brief, doc)
  if (shape) return bad(`${final} passes check and renders, but ${shape}`)
  const types = [...new Set((doc.blocks as { type: string }[]).map((b) => b.type))].join(', ')
  return {
    brief,
    ok: true,
    line: `${brief}: ${final} passes check on run ${runs} and renders (${doc.blocks.length} block${doc.blocks.length === 1 ? '' : 's'}: ${types}).`,
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const record = args.includes('--record')
  const folder = args.find((a) => !a.startsWith('--'))
  if (!folder) {
    process.stderr.write(
      'usage: npx tsx --conditions=bun tests/acceptance/authoring-eval/check-docs.ts <folder> [--record]\n',
    )
    process.exit(2)
  }
  const root = resolve(process.env['INIT_CWD'] ?? process.cwd(), folder)
  const [results, seconds] = await timed(async () => {
    const all: BriefResult[] = []
    for (const b of Object.keys(BRIEFS) as (keyof typeof BRIEFS)[])
      all.push(await checkBrief(root, b))
    return all
  })
  for (const r of results) {
    process.stdout.write(`${r.ok ? 'ok  ' : 'FAIL'} ${r.line}\n`)
    if (r.output) process.stdout.write(`${r.output.replace(/^/gm, '     ')}\n`)
  }
  const passed = results.filter((r) => r.ok).length
  if (record) {
    const row: RowResult = {
      row: '4',
      title: 'An agent writes a valid document from the skill alone',
      status: passed === Object.keys(BRIEFS).length ? 'pass' : 'fail',
      summary: `${passed} of ${Object.keys(BRIEFS).length} briefed documents pass check by the second run and render; check ${
        results.some((r) => r.line.includes('check crashed'))
          ? 'crashed on at least one file'
          : 'never crashed'
      }.`,
      details: ['Checked with authoring-eval/check-docs.ts.', ...results.map((r) => r.line)],
      seconds,
    }
    await writeResults([row])
    process.stdout.write('recorded row 4 in the results page\n')
  }
  process.exit(passed === Object.keys(BRIEFS).length ? 0 : 1)
}
