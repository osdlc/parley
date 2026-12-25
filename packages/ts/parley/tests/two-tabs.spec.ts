/**
 * Two tabs on one document in a real browser: each tab's answers survive the other's saves, and
 * each tab comes to show the other's. Runs under `@playwright/test`; a missing Chromium fails the
 * run.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { chromium, expect, test } from '@playwright/test'

import type { ParleyDoc } from '../src/lib/compose.ts'
import type { Answers } from '../src/lib/doc.ts'
import { startServer, type Server } from '../src/commands/serve.ts'
import { cspSafe } from './csp-wait.ts'
import { showQuestions } from './panes.ts'

interface Page {
  goto(url: string): Promise<unknown>
  fill(selector: string, text: string): Promise<void>
  check(selector: string): Promise<void>
  isChecked(selector: string): Promise<boolean>
  inputValue(selector: string): Promise<string>
  evaluate(expr: string): Promise<unknown>
  close(): Promise<void>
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

const DOC: ParleyDoc = {
  id: 'demo',
  title: 'Demo',
  created: '2026-10-16',
  blocks: [
    {
      type: 'question',
      id: 'asks',
      questions: [
        { id: 'why', kind: 'text', prompt: 'Why?' },
        {
          id: 'how',
          kind: 'single',
          prompt: 'How?',
          options: [
            { id: 'a', title: 'A' },
            { id: 'b', title: 'B' },
          ],
        },
      ],
    },
  ],
}
const WHY = '[data-question-note="why"]'
const HOW_A = 'input[data-question="how"][value="a"]'
const until = async (ok: () => boolean, ms = 15000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (ok()) return
  throw new Error('timed out')
}

test.describe('two tabs on one document', () => {
  let base: string
  let dir: string
  let server: Server
  let port: number
  let pages: Page[] = []
  const onDisk = (): Answers | undefined => {
    try {
      return JSON.parse(readFileSync(join(dir, 'demo.answers.json'), 'utf8')) as Answers
    } catch {
      return undefined
    }
  }
  const open = async () => {
    const page = cspSafe(await browser!.newPage())
    pages.push(page)
    await page.goto(`http://127.0.0.1:${port}/d/demo`)
    await showQuestions(page)
    await page.waitForFunction(
      `document.querySelector('#persist').textContent === 'saved to server'`,
    )
    return page
  }
  const reset = async () => {
    for (const p of pages) await p.close().catch(() => {})
    pages = []
    rmSync(join(dir, 'demo.answers.json'), { force: true })
  }

  test.beforeAll(async () => {
    base = mkdtempSync(join(tmpdir(), 'parley-two-tabs-'))
    dir = join(base, 'docs')
    mkdirSync(dir)
    writeFileSync(join(dir, 'demo.json'), JSON.stringify(DOC))
    server = startServer({ dir, port: 0, root: base })
    port = await server.ready
  })
  test.beforeEach(reset)
  test.afterEach(reset)
  test.afterAll(async () => {
    test.setTimeout(60_000)
    await browser?.close()
    await server?.close()
    rmSync(base, { recursive: true, force: true })
  })

  test("one tab answering between the other's keystrokes keeps both answers", async () => {
    test.setTimeout(60_000)
    const a = await open()
    const b = await open()
    await b.fill(WHY, 'B types')
    await until(() => onDisk()?.choices.why?.note === 'B types')
    // Tab A answers; tab B, which has not re-read, types again at once.
    await a.check(HOW_A)
    await until(() => onDisk()?.choices.how?.selected[0] === 'a')
    await b.fill(WHY, 'B types again')
    await until(() => onDisk()?.choices.why?.note === 'B types again')
    await sleep(500)
    expect(onDisk()!.choices.how!.selected).toEqual(['a'])
    // Each tab comes to show the other's answer.
    await b.waitForFunction(`document.querySelector('${HOW_A}').checked`)
    await a.waitForFunction(`document.querySelector('${WHY}').value === 'B types again'`)
  })

  test('two tabs answering different questions at the same moments both keep their answers', async () => {
    test.setTimeout(60_000)
    const a = await open()
    const b = await open()
    for (let i = 0; i < 6; i++)
      await Promise.all([
        a.fill(WHY, `A ${i}`),
        b.check(`input[data-question="how"][value="${i % 2 ? 'b' : 'a'}"]`),
      ])
    await until(() => {
      const d = onDisk()
      return d?.choices.how?.selected[0] === 'b' && d.choices.why?.note === 'A 5'
    })
    await sleep(500)
    expect(onDisk()!.choices.how!.selected).toEqual(['b'])
    expect(onDisk()!.choices.why!.note).toBe('A 5')
  })
})
