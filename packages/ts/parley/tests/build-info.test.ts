/** The build stamp and the stale-server check (src/lib/build-info.ts). */
import { mkdtempSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, describe, expect, test } from 'vitest'

import { BUILD_ID, BUILT, staleCheck, versionLine } from '../src/lib/build-info.ts'

const dir = mkdtempSync(join(tmpdir(), 'parley-build-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

/** Write `text` with an mtime `s` seconds after the epoch, and return that mtime in ms. */
function write(file: string, text: string, s: number): number {
  writeFileSync(file, text)
  utimesSync(file, s, s)
  return statSync(file).mtimeMs
}

describe('build info', () => {
  test('a run from source has the build id "source" and no date', () => {
    expect(BUILD_ID).toBe('source')
    expect(BUILT).toBe('')
    expect(versionLine()).toMatch(/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)? \(build source\)$/)
  })

  test('stale only once the file holds another build', () => {
    const file = join(dir, 'parley.mjs')
    const at = write(file, '// 0123456789ab', 1000)
    const stale = staleCheck({ file, at, build: '0123456789ab' })
    expect(stale()).toBe(false)
    // Rewritten with the same build: not stale.
    write(file, '// 0123456789ab again', 2000)
    expect(stale()).toBe(false)
    write(file, '// ba9876543210', 3000)
    expect(stale()).toBe(true)
    // While the file is gone, as in an install, the last answer stands.
    rmSync(file)
    expect(stale()).toBe(true)
    write(file, '// 0123456789ab', 4000)
    expect(stale()).toBe(false)
    rmSync(file)
    expect(stale()).toBe(false)
  })

  test('an entry that imports its chunks is checked with them (the npm dist)', () => {
    const d = mkdtempSync(join(dir, 'dist-'))
    const entry = join(d, 'parley.js')
    const chunk = join(d, 'chunk-AB12CD.js')
    write(chunk, 'const b = "0123456789ab 2026-10-21"', 1000)
    const at = write(entry, 'import { a } from "./chunk-AB12CD.js";', 1000)
    const stale = staleCheck({ file: entry, at, build: '0123456789ab' })
    // Reinstalled, same build: the entry is rewritten and its chunk still holds the id.
    write(entry, 'import { a } from "./chunk-AB12CD.js"; ', 2000)
    expect(stale()).toBe(false)
    write(chunk, 'const b = "ba9876543210 2026-10-22"', 3000)
    write(entry, 'import { a } from "./chunk-AB12CD.js";', 3000)
    expect(stale()).toBe(true)
  })

  test('a check in the middle of an install is made again once the chunk is there', () => {
    const d = mkdtempSync(join(dir, 'half-'))
    const entry = join(d, 'parley.js')
    const at = write(entry, '// 0123456789ab', 1000)
    const stale = staleCheck({ file: entry, at, build: '0123456789ab' })
    write(entry, 'import { a } from "./chunk-EF34GH.js";', 2000)
    expect(stale()).toBe(false)
    const chunk = join(d, 'chunk-EF34GH.js')
    write(chunk, 'const b = "ba9876543210 2026-10-22"', 2000)
    expect(stale()).toBe(true)
    // A chunk read half-written: its rest arrives, and the entry stays as it is.
    write(chunk, 'const b = "01234', 3000)
    expect(stale()).toBe(true)
    write(chunk, 'const b = "0123456789ab 2026-10-21"', 4000)
    expect(stale()).toBe(false)
  })

  test('a run from source is never stale', () => {
    const file = join(dir, 'cli.ts')
    const at = write(file, 'a', 1000)
    const stale = staleCheck({ file, at, build: 'source' })
    write(file, 'b', 2000)
    expect(stale()).toBe(false)
  })
})
