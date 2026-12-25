/**
 * `pnpm run bundle --out <dir>` (scripts/bundle.ts): the folders it refuses before it builds.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { spawnRunner } from '@osdlc/command-seam'
import { afterAll, describe, expect, test } from 'vitest'

const PKG = join(import.meta.dirname, '..')
const dir = mkdtempSync(join(tmpdir(), 'parley-bundle-out-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const bundle = (...args: string[]) =>
  spawnRunner('npx').run(['tsx', 'scripts/bundle.ts', ...args], { cwd: PKG })

describe('bundle --out', () => {
  test('refuses a folder with other files in it, and leaves them', () => {
    const kept = join(dir, 'kept.txt')
    writeFileSync(kept, 'not a build')
    const r = bundle('--out', dir)
    expect(r.exitCode).toBe(1)
    expect(r.stderr).toContain('is not empty and holds no skill build')
    expect(readFileSync(kept, 'utf8')).toBe('not a build')
    // A cold tsx start: 60 s so a loaded machine does not time it out.
  }, 60_000)

  test('does not go with --check', () => {
    const r = bundle('--check', '--out', join(dir, 'new'))
    expect(r.exitCode).toBe(1)
    expect(r.stderr).toContain('--out does not go with --check')
  }, 60_000)
})
