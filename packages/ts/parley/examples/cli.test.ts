/**
 * The CLI as a function, `main` from `@osdlc/parley`: run a `parley` command with its output
 * streams passed in, and get the exit code. This is experimental.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, expect, test } from 'vitest'

import { main } from '@osdlc/parley'
import type { CliContext } from '@osdlc/parley'

import { pickACache } from './pick-a-cache.ts'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'parley-example-'))
  writeFileSync(join(dir, 'pick-a-cache.json'), JSON.stringify(pickACache))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

/** A context that collects what the command prints. */
function capture(): { ctx: CliContext; out: () => string; err: () => string } {
  let out = ''
  let err = ''
  const ctx: CliContext = {
    cwd: dir,
    env: { PARLEY_HINTS: '0' },
    io: { stdout: (s) => (out += s), stderr: (s) => (err += s) },
  }
  return { ctx, out: () => out, err: () => err }
}

test('run a command: the exit code is returned and the output goes to the context', async () => {
  const run = capture()
  expect(await main(['check', 'pick-a-cache.json'], run.ctx)).toBe(0)
  expect(run.out()).toContain('ok')
})

test('a command that fails returns 1, and a bad call returns 2', async () => {
  const missing = capture()
  expect(await main(['check', 'no-such-file.json'], missing.ctx)).toBe(1)
  expect(missing.out() + missing.err()).not.toBe('')

  const usage = capture()
  expect(await main(['check'], usage.ctx)).toBe(2)
})

test('--json prints one object', async () => {
  const run = capture()
  expect(await main(['get', 'pick-a-cache.json', 'cache', '--json'], run.ctx)).toBe(0)
  expect(JSON.parse(run.out())).toMatchObject({ ok: true, command: 'get' })
})
