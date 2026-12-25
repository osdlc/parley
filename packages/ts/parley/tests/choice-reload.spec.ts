/**
 * Choice questions in a real browser: a note and the picks, before and after a reload. "None of
 * these, or I have a question" and the options exclude each other, and the saved answers file
 * always matches what is ticked. Runs under `@playwright/test`; a missing Chromium fails the run.
 *
 * With PARLEY_SHOTS=<folder> a last test writes element shots of two states after a reload, light
 * and dark, named with PARLEY_SHOTS_TAG (default `after`; run it on the old code with `before`).
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { chromium, expect, test } from '@playwright/test'

import type { ParleyDoc } from '../src/lib/compose.ts'
import { type Answers, emptyAnswers } from '../src/lib/doc.ts'
import { startServer, type Server } from '../src/commands/serve.ts'
import { cspSafe } from './csp-wait.ts'
import { inBars, showQuestions } from './panes.ts'

interface Page {
  addInitScript(script: string): Promise<void>
  goto(url: string): Promise<unknown>
  fill(selector: string, text: string): Promise<void>
  check(selector: string): Promise<void>
  uncheck(selector: string): Promise<void>
  isChecked(selector: string): Promise<boolean>
  reload(): Promise<unknown>
  evaluate(fn: string): Promise<unknown>
  close(): Promise<void>
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  emulateMedia(opts: { colorScheme: 'light' | 'dark' }): Promise<void>
  locator(selector: string): { screenshot(opts: { path: string }): Promise<unknown> }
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
  created: '2026-10-11',
  blocks: [
    {
      type: 'question',
      id: 'asks',
      questions: [
        {
          id: 'multi',
          kind: 'multi',
          prompt: 'Which?',
          options: [
            { id: 'a', title: 'A' },
            { id: 'b', title: 'B' },
          ],
        },
        {
          id: 'single',
          kind: 'single',
          prompt: 'Which one?',
          options: [
            { id: 'a', title: 'A' },
            { id: 'b', title: 'B' },
          ],
        },
      ],
    },
  ],
}

const opt = (q: string, v: string) => `input[data-question="${q}"][value="${v}"]`
const noteOf = (q: string) => `[data-question-note="${q}"]`
const until = async (ok: () => boolean, ms = 15000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (ok()) return
  throw new Error('timed out')
}

test.describe('choice questions, before and after a reload', () => {
  let base: string
  let dir: string
  let server: Server
  let port: number
  const onDisk = () => JSON.parse(readFileSync(join(dir, 'demo.answers.json'), 'utf8')) as Answers
  /** Wait for the saved choice to match, then return it. */
  const saved = async (q: string, ok: (c: Answers['choices'][string]) => boolean) => {
    await until(() => {
      try {
        const c = onDisk().choices[q]
        return !!c && ok(c)
      } catch {
        return false
      }
    })
    return onDisk().choices[q]!
  }
  let pages: Page[] = []
  const open = async () => {
    const page = await inBars(cspSafe(await browser!.newPage()))
    pages.push(page)
    await page.goto(`http://127.0.0.1:${port}/d/demo`)
    await showQuestions(page)
    await page.waitForFunction(
      `document.querySelector('#persist').textContent === 'saved to server'`,
    )
    return page
  }
  const reloadPage = async (page: Page) => {
    await page.reload()
    await page.waitForFunction(
      `document.querySelector('#persist').textContent === 'saved to server'`,
    )
  }
  const resetState = async () => {
    for (const p of pages) await p.close().catch(() => {})
    pages = []
    // The first-visit card is closed, or each load would open the conversation on Threads for it.
    writeFileSync(
      join(dir, 'demo.answers.json'),
      JSON.stringify({ ...emptyAnswers('demo'), settings: { intro: '2026-10-10T00:00:00.000Z' } }),
    )
  }

  test.beforeAll(async () => {
    base = mkdtempSync(join(tmpdir(), 'parley-choice-'))
    dir = join(base, 'docs')
    mkdirSync(dir)
    writeFileSync(join(dir, 'demo.json'), JSON.stringify(DOC))
    server = startServer({ dir, port: 0, root: base })
    port = await server.ready
  })
  test.beforeEach(resetState)
  test.afterEach(resetState)
  test.afterAll(async () => {
    test.setTimeout(60_000)
    await browser?.close()
    await server?.close()
    rmSync(base, { recursive: true, force: true })
  })

  for (const q of ['multi', 'single'] as const) {
    for (const reload of [false, true]) {
      const when = reload ? 'after a reload' : 'on first load'
      test(`${q}: a note, then a pick, then no pick, then no note (${when})`, async () => {
        test.setTimeout(60000)
        const page = await open()
        // Words with nothing ticked are an ask.
        await page.fill(noteOf(q), 'a question')
        const ask = await saved(q, (c) => c.ask === 'a question')
        expect(ask.selected).toEqual([])
        expect(await page.isChecked(opt(q, '__ask'))).toBe(true)

        if (reload) {
          await reloadPage(page)
          await page.waitForFunction(
            `document.querySelector('${noteOf(q)}').value === 'a question'`,
          )
          expect(await page.isChecked(opt(q, '__ask'))).toBe(true)
        }

        // A pick replaces the ask and keeps the note.
        await page.check(opt(q, 'b'))
        const picked = await saved(q, (c) => c.selected.length === 1)
        expect(picked.selected).toEqual(['b'])
        expect(picked.note).toBe('a question')
        expect(picked.ask).toBeUndefined()
        expect(await page.isChecked(opt(q, '__ask'))).toBe(false)

        // Unticking the last option leaves the note with no pick.
        if (q === 'multi') {
          await page.uncheck(opt(q, 'b'))
          const none = await saved(q, (c) => c.selected.length === 0)
          expect(none.note).toBe('a question')
          expect(none.ask).toBeUndefined()
          expect(await page.isChecked(opt(q, '__ask'))).toBe(false)
          await page.check(opt(q, 'b'))
          await saved(q, (c) => c.selected.length === 1)
        }

        // Clearing the note keeps the pick.
        await page.fill(noteOf(q), '')
        const cleared = await saved(q, (c) => !c.note)
        expect(cleared.selected).toEqual(['b'])
        expect(cleared.ask).toBeUndefined()

        // Clearing an ask unticks "None of these" and saves no ask.
        if (q === 'multi') await page.uncheck(opt(q, 'b'))
        else await page.check(opt(q, '__ask'))
        await page.fill(noteOf(q), 'again')
        await saved(q, (c) => c.ask === 'again')
        if (reload) {
          await reloadPage(page)
          await page.waitForFunction(`document.querySelector('${noteOf(q)}').value === 'again'`)
        }
        await page.fill(noteOf(q), '')
        const empty = await saved(q, (c) => c.ask === undefined || c.ask === '')
        expect(empty.selected).toEqual([])
        expect(!empty.ask).toBe(true)
        expect(await page.isChecked(opt(q, '__ask'))).toBe(false)
      })
    }
  }

  for (const q of ['multi', 'single'] as const) {
    for (const reload of [false, true]) {
      const when = reload ? 'after a reload' : 'on first load'
      const again = async (page: Page) => {
        if (!reload) return page
        await reloadPage(page)
        await page.waitForFunction(`document.querySelector('${noteOf(q)}') !== null`)
        return page
      }
      test(`${q}: ticking "None of these" by hand, with no words and over a pick (${when})`, async () => {
        test.setTimeout(60000)
        const page = await again(await open())
        // A pick, then "None of these": the pick is replaced, not kept beside it.
        await page.check(opt(q, 'b'))
        await saved(q, (c) => String(c.selected) === 'b')
        await again(page)
        await page.check(opt(q, '__ask'))
        const asked = await saved(q, (c) => c.ask === '')
        expect(asked.selected).toEqual([])
        expect(await page.isChecked(opt(q, 'b'))).toBe(false)
        expect(await page.isChecked(opt(q, '__ask'))).toBe(true)

        // It stays ticked with no words, also after a reload, and a pick then replaces it.
        await again(page)
        expect(await page.isChecked(opt(q, '__ask'))).toBe(true)
        await page.check(opt(q, 'a'))
        const picked = await saved(q, (c) => String(c.selected) === 'a')
        expect(picked.selected).toEqual(['a'])
        expect(picked.ask).toBeUndefined()
        expect(await page.isChecked(opt(q, '__ask'))).toBe(false)
      })
    }
  }

  const shots = process.env.PARLEY_SHOTS
  test('screenshots of the choice states after a reload', async () => {
    test.skip(!shots)
    test.setTimeout(60000)
    const tag = process.env.PARLEY_SHOTS_TAG ?? 'after'
    const page = await open()
    const shoot = async (name: string) => {
      await sleep(500)
      for (const theme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: theme })
        await sleep(200)
        await page
          .locator('#q-multi')
          .screenshot({ path: join(shots!, `${name}--${tag}--${theme}.png`) })
      }
      await page.emulateMedia({ colorScheme: 'light' })
    }
    // Words with nothing ticked, a reload, then a pick.
    await page.fill(noteOf('multi'), 'a question')
    await sleep(1000)
    await reloadPage(page)
    await page.check(opt('multi', 'b'))
    await shoot('pick-after-reload')
    // An ask, a reload, then its words cleared.
    await page.uncheck(opt('multi', 'b'))
    await page.fill(noteOf('multi'), 'again')
    await sleep(1000)
    await reloadPage(page)
    await page.fill(noteOf('multi'), '')
    await shoot('words-cleared-after-reload')
  })
})
