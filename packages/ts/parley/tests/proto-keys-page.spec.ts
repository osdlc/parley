/**
 * The page in a real browser with reserved names in the answers file: a comment on a node called
 * `constructor`, choices and seen marks under `__proto__` and `toString`. The page loads without a
 * script error, and a save keeps those entries. Runs under `@playwright/test`; a missing Chromium
 * fails the run.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { chromium, expect, test } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import type { Answers } from '../src/lib/doc.ts'
import { cspSafe } from './csp-wait.ts'
import { showQuestions } from './panes.ts'

interface Page {
  goto(url: string): Promise<unknown>
  check(selector: string): Promise<void>
  evaluate(fn: string): Promise<unknown>
  on(event: 'pageerror', cb: (e: Error) => void): void
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
}
interface Browser {
  newPage(): Promise<Page>
  close(): Promise<void>
}

let browser: Browser | undefined
test.beforeAll(async () => {
  browser = (await chromium.launch()) as unknown as Browser
})

const DOC = {
  id: 'demo',
  title: 'Demo',
  created: '2026-10-11',
  blocks: [
    {
      type: 'question',
      id: 'asks',
      questions: [
        {
          id: 'q1',
          prompt: 'Pick',
          kind: 'single',
          options: [
            { id: 'a', title: 'A' },
            { id: 'b', title: 'B' },
          ],
        },
      ],
    },
  ],
}
const AT = '2026-10-17T10:00:00.000Z'
const keyed = <T>(keys: string[], value: T): Record<string, T> =>
  Object.fromEntries(keys.map((k) => [k, value]))

test.describe('the page with reserved names in the answers', () => {
  let dir: string
  let server: Server
  let port: number
  test.beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'parley-proto-page-'))
    writeFileSync(join(dir, 'demo.json'), JSON.stringify(DOC))
    const answers: Answers = {
      doc: 'demo',
      updated: AT,
      verdict: 'reviewing',
      comments: [{ id: 'c1', node: 'constructor', text: 'a comment', at: AT }],
      choices: keyed(['__proto__', 'constructor', 'toString'], { selected: ['b'], at: AT }),
      seen: keyed(['__proto__', 'hasOwnProperty'], 'h'),
    }
    writeFileSync(join(dir, 'demo.answers.json'), JSON.stringify(answers))
    server = startServer({ dir, port: 0, root: dir })
    port = await server.ready
  })
  test.afterAll(async () => {
    test.setTimeout(60_000)
    await browser?.close()
    await server?.close()
    rmSync(dir, { recursive: true, force: true })
  })

  test('loads without a script error and a save keeps every entry', async () => {
    const page = cspSafe(await browser!.newPage())
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(`http://127.0.0.1:${port}/d/demo`)
    await showQuestions(page)
    await page.waitForFunction(
      `document.querySelector('#persist').textContent === 'saved to server'`,
    )
    await page.check('input[data-question="q1"][value="a"]')
    const onDisk = () => JSON.parse(readFileSync(join(dir, 'demo.answers.json'), 'utf8')) as Answers
    const until = async (ok: () => boolean) => {
      for (const end = Date.now() + 15000; Date.now() < end; await sleep(100)) if (ok()) return
      throw new Error('timed out')
    }
    await until(() => !!onDisk().choices.q1)
    const got = onDisk()
    expect(Object.keys(got.choices).sort()).toEqual(['__proto__', 'constructor', 'q1', 'toString'])
    expect(Object.keys(got.seen ?? {}).sort()).toEqual(['__proto__', 'hasOwnProperty', 'q1'])
    expect(got.comments.map((c) => c.node)).toEqual(['constructor'])
    expect(errors).toEqual([])
  })
})
