import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { spawnRunner } from '@osdlc/command-seam'
import { expect, test } from 'vitest'

import { NODE_TS } from './node-ts.ts'

const SCRIPT = join(import.meta.dirname, '..', 'scripts', 'size-budget.ts')
const BIG = String(1024 * 1024 * 1024)

function run(...args: string[]) {
  const r = spawnRunner(process.execPath).run([...NODE_TS, SCRIPT, ...args], {
    cwd: join(import.meta.dirname, '..'),
  })
  return { code: r.exitCode, out: r.stdout, err: r.stderr }
}

test('prints both sizes and names the largest page', () => {
  const r = run('--bundle-limit', BIG, '--page-limit', BIG)
  expect(r.code).toBe(0)
  expect(r.out).toContain('parley.mjs:')
  expect(r.out).toContain('largest page examples/')
})

test('fails and names the bundle when it is over', () => {
  const r = run('--bundle-limit', '10', '--page-limit', BIG)
  expect(r.code).toBe(1)
  expect(r.err).toContain('parley.mjs')
  expect(r.err).not.toContain('page')
})

test('fails and names the page when it is over', () => {
  const r = run('--bundle-limit', BIG, '--page-limit', '10')
  expect(r.code).toBe(1)
  expect(r.err).toContain('largest page')
})

test('a limit equal to the size passes and one byte less fails', () => {
  const bytes = Number(/(\d+) bytes/.exec(run('--bundle-limit', BIG, '--page-limit', BIG).out)![1])
  expect(run('--bundle-limit', String(bytes), '--page-limit', BIG).code).toBe(0)
  expect(run('--bundle-limit', String(bytes - 1), '--page-limit', BIG).code).toBe(1)
})

test('a bad limit exits 2', () => {
  expect(run('--page-limit', 'abc').code).toBe(2)
  expect(run('--bundle-limit').code).toBe(2)
})

test('--json prints rows as JSON', () => {
  const r = run('--json', '--bundle-limit', BIG, '--page-limit', BIG)
  const names = (JSON.parse(r.out) as { rows: { name: string }[] }).rows.map((x) => x.name)
  expect(names.slice(0, 2)).toEqual(['parley.mjs', expect.stringMatching(/^largest page /)])
})

test('counts the built page library and fails when it is over', () => {
  if (!existsSync(join(import.meta.dirname, '..', 'dist', 'page.js'))) return
  expect(run('--bundle-limit', BIG, '--page-limit', BIG).out).toContain('page.js:')
  const r = run('--bundle-limit', BIG, '--page-limit', BIG, '--page-lib-limit', '10')
  expect(r.code).toBe(1)
  expect(r.err).toContain('page.js')
})
