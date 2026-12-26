/**
 * The lock two `serve` commands started together take turns on (`claimStart`): one holds it, a
 * lock whose process is only just writing it is not taken for an abandoned one, and a lock left by
 * a dead process is taken over by one waiter.
 */
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, expect, test } from 'vitest'

import { claimStart, serverFile, serversDir } from '../src/lib/answers-file.ts'
import { HOST } from '../src/lib/file-lock.ts'
import { NODE_TS } from './node-ts.ts'

const SRC = join(import.meta.dirname, '../src')
let dir = ''
const lockFile = () => serverFile(dir).replace(/\.json$/, '.lock')
const age = (seconds: number) => {
  const then = Date.now() / 1000 - seconds
  utimesSync(lockFile(), then, then)
}
/** A pid no process has: one that has just exited. */
async function deadPid(): Promise<number> {
  const gone = spawn('true')
  await new Promise((done) => gone.on('exit', done))
  return gone.pid!
}
const lockOf = (pid: number) => JSON.stringify({ pid, host: HOST, token: 'theirs' }) + '\n'

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'parley-start-lock-'))
  mkdirSync(serversDir(), { recursive: true })
})
afterEach(() => {
  rmSync(lockFile(), { force: true })
  rmSync(dir, { recursive: true, force: true })
})

test('one holder at a time; the next takes it once it is released', () => {
  const first = claimStart(dir)!
  expect(readFileSync(lockFile(), 'utf8')).toContain(String(process.pid))
  expect(claimStart(dir)).toBeUndefined()
  first()
  const second = claimStart(dir)
  expect(second).toBeDefined()
  second!()
})

test('a lock with nothing in it yet is held: its process may be about to write to it', () => {
  writeFileSync(lockFile(), '')
  expect(claimStart(dir)).toBeUndefined()
  expect(readFileSync(lockFile(), 'utf8')).toBe('')
  // A few seconds later it is left from a crash.
  age(10)
  const mine = claimStart(dir)
  expect(mine).toBeDefined()
  mine!()
})

test('a release leaves a lock that another process holds by then', () => {
  const mine = claimStart(dir)!
  writeFileSync(lockFile(), lockOf(process.ppid))
  mine()
  expect(readFileSync(lockFile(), 'utf8')).toBe(lockOf(process.ppid))
})

test('of several processes that find a dead lock at once, one takes it', async () => {
  const script = join(dir, 'taker.mts')
  writeFileSync(
    script,
    `import { claimStart } from ${JSON.stringify(join(SRC, 'lib/answers-file.ts'))}
let got
process.stdin.once('data', () => {
  got = claimStart(process.argv[2])
  process.stdout.write(got ? 'got' : 'no')
})
process.stdin.on('end', () => got?.())
process.stdout.write('ready')
`,
  )
  const takers = Array.from({ length: 4 }, () =>
    spawn(process.execPath, [...NODE_TS, script, dir], { stdio: ['pipe', 'pipe', 'inherit'] }),
  )
  const next = (c: (typeof takers)[number]) =>
    new Promise<string>((done) => c.stdout.once('data', (d) => done(String(d))))
  try {
    await Promise.all(takers.map(next))
    writeFileSync(lockFile(), lockOf(await deadPid()))
    const said = Promise.all(takers.map(next))
    for (const c of takers) c.stdin.write('go')
    // The winner keeps the lock until its input ends, so each of the others looks while it is held.
    expect((await said).sort()).toEqual(['got', 'no', 'no', 'no'])
  } finally {
    for (const c of takers) c.stdin.end()
    await Promise.all(takers.map((c) => new Promise((done) => c.on('close', done))))
  }
}, 60_000)
