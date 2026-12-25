import { afterEach, describe, expect, test } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { BRIEFS, checkBrief } from './acceptance/authoring-eval/check-docs.ts'

const EXAMPLE = join(import.meta.dirname, '../examples/sql/orders-fulfillment-review.json')

/** A document that passes check and the brief's shape rules, with the brief's id. */
function good(brief: keyof typeof BRIEFS): string {
  const id = BRIEFS[brief]
  if (brief === 'narrative')
    return JSON.stringify({
      id,
      title: 'Why we stream exports',
      created: '2026-10-17',
      blocks: [{ type: 'prose', id: 'p', text: 'The export job grew slow. '.repeat(120) }],
    })
  return JSON.stringify({ ...JSON.parse(readFileSync(EXAMPLE, 'utf8')), id })
}

/** A document that fails check (a prose block with no text) with the brief's id. */
const broken = (brief: keyof typeof BRIEFS) =>
  JSON.stringify({
    id: BRIEFS[brief],
    title: 'Broken',
    created: '2026-10-17',
    blocks: [{ type: 'prose', id: 'p' }],
  })

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

/** Writes `out/<brief>/...` from `{ 'attempt-1': text, 'attempt-2': text, final: text }`. */
function run(
  brief: keyof typeof BRIEFS,
  files: Record<string, string>,
  extra: Record<string, string> = {},
) {
  const folder = mkdtempSync(join(tmpdir(), 'parley-check-docs-test-'))
  dirs.push(folder)
  const id = `${BRIEFS[brief]}.json`
  const dir = join(folder, brief)
  for (const [name, text] of Object.entries(files)) {
    if (name === 'final') writeFileSync((mkdirSync(dir, { recursive: true }), join(dir, id)), text)
    else {
      mkdirSync(join(dir, name), { recursive: true })
      writeFileSync(join(dir, name, id), text)
    }
  }
  for (const [path, text] of Object.entries(extra)) {
    mkdirSync(join(dir, path, '..'), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  return checkBrief(folder, brief)
}

describe('the authoring eval checker', () => {
  // Each brief starts the CLI several times. All three take about 5 s idle, over 15 s under load.
  test('all three briefs pass on the first attempt', { timeout: 60_000 }, async () => {
    for (const brief of Object.keys(BRIEFS) as (keyof typeof BRIEFS)[]) {
      const text = good(brief)
      const r = await run(brief, { 'attempt-1': text, final: text })
      expect(r.line).toContain('passes check on run 1')
      expect(r.ok).toBe(true)
    }
  })

  test('a brief that fails and is then fixed passes', { timeout: 30_000 }, async () => {
    const text = good('narrative')
    const r = await run('narrative', {
      'attempt-1': broken('narrative'),
      'attempt-2': text,
      final: text,
    })
    expect(r.line).toContain('passes check on run 2')
    expect(r.ok).toBe(true)
  })

  test('a brief that fails twice fails, with the output kept off the page line', async () => {
    const r = await run('narrative', {
      'attempt-1': broken('narrative'),
      'attempt-2': broken('narrative'),
      final: broken('narrative'),
    })
    expect(r.ok).toBe(false)
    expect(r.line).toBe('narrative: attempt-2/why-we-stream-exports.json fails check on run 2')
    expect(r.output).toBeTruthy()
  })

  test('a third attempt fails', async () => {
    const text = good('narrative')
    const r = await run(
      'narrative',
      { 'attempt-1': broken('narrative'), 'attempt-2': broken('narrative'), final: text },
      { 'attempt-3/why-we-stream-exports.json': text },
    )
    expect(r.ok).toBe(false)
    expect(r.line).toContain('unexpected attempt-3')
  })

  test('a second attempt after a passing first, a stray file, and a changed copy fail', async () => {
    const text = good('narrative')
    const second = await run('narrative', { 'attempt-1': text, 'attempt-2': text, final: text })
    expect(second.line).toContain('no reason for a second run')
    const stray = await run('narrative', { 'attempt-1': text, final: text }, { 'notes.json': '{}' })
    expect(stray.line).toContain('unexpected notes.json')
    const changed = await run('narrative', { 'attempt-1': text, final: text + '\n' })
    expect(changed.line).toContain('is not the same as the last attempt')
  })
})
