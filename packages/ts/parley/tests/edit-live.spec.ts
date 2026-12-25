/**
 * An edit command on a served document reaches the open page in place: `parley set` and
 * `parley add` write by temp file and rename, the server's folder watch sees the new document, and
 * the page swaps it in without a navigation. The write hint names the listener, since a server runs.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium, expect, test } from '@playwright/test'
import type { CliContext } from '@osdlc/cli-tool'

import { add, set } from '../src/commands/edit.ts'
import { startServer, type Server } from '../src/commands/serve.ts'
import { cspSafe } from './csp-wait.ts'

interface Page {
  goto(url: string): Promise<unknown>
  evaluate<T>(fn: string): Promise<T>
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  close(): Promise<void>
}

const DOC = {
  id: 'live',
  title: 'Live',
  created: '2026-10-21',
  blocks: [{ id: 'intro', type: 'prose', text: 'The first text.' }],
}

let base: string
let dir: string
let server: Server
let port: number
let browser: { newPage(): Promise<Page>; close(): Promise<void> } | undefined
test.beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'parley-edit-live-'))
  dir = join(base, 'docs', 'parley')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'live.json'), JSON.stringify(DOC))
  server = startServer({ dir, port: 0, root: base })
  port = await server.ready
  browser = (await chromium.launch()) as unknown as typeof browser
})
test.afterAll(async () => {
  await browser?.close()
  await server?.close()
  rmSync(base, { recursive: true, force: true })
})

const run = (cmd: typeof set, args: string[]) => {
  let out = ''
  const ctx = {
    cwd: base,
    env: {},
    io: { stdout: (s: string) => (out += s), stderr: (s: string) => (out += s) },
  } as unknown as CliContext
  return { code: cmd(args, ctx), out }
}

test('set and add on a served document update the open page in place', async () => {
  test.setTimeout(60_000)
  const page = cspSafe(await browser!.newPage())
  await page.goto(`http://127.0.0.1:${port}/d/live`)
  await page.waitForFunction(`document.body.textContent.includes('The first text.')`)
  await page.evaluate(`window.marker = 'kept'`)
  const r = run(set, ['docs/parley/live.json', 'intro', 'text=The edited text.'])
  expect(r.code).toBe(0)
  expect(r.out).toContain('parley open docs/parley/live.json')
  await page.waitForFunction(`document.body.textContent.includes('The edited text.')`)
  expect(
    run(add, [
      'docs/parley/live.json',
      '--in',
      'live',
      'type=prose',
      'title=More',
      'text=An added block.',
    ]).code,
  ).toBe(0)
  await page.waitForFunction(`document.body.textContent.includes('An added block.')`)
  expect(await page.evaluate<string>(`window.marker`)).toBe('kept')
  await page.close()
})
