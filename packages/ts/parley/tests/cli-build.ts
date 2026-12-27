/**
 * Vitest's global setup: builds the CLI from the source once per run, into a temp folder of its
 * own, for the tests that spawn it (`built-cli.ts`). A spawn of the build starts in about 90 ms; one
 * of the source, through tsx, compiles every module again and takes about 640 ms. The build is
 * made here, not read from `dist/` or `build/skill/`, so it is never older than the source.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { runChecked, spawnRunner } from '@osdlc/command-seam'

import { NODE_TS } from './node-ts.ts'

export default function setup(): () => void {
  const base = mkdtempSync(join(tmpdir(), 'parley-cli-'))
  const out = join(base, 'parley')
  const root = join(import.meta.dirname, '..')
  runChecked(
    spawnRunner(process.execPath),
    [...NODE_TS, join(root, 'scripts', 'bundle.ts'), '--out', out],
    { cwd: root },
  )
  // The workers inherit it.
  process.env['PARLEY_TEST_CLI'] = join(out, 'parley.mjs')
  return () => rmSync(base, { recursive: true, force: true })
}
