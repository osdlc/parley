/**
 * Shots of question priority: the Questions tab (with the meter) and the contents tree, at 400 and
 * 1440 px, light and dark. Runs only with PARLEY_SHOTS=<folder>. PARLEY_SHOTS_TAG=before is run in a checkout of the
 * base branch, which does not know the field, so it drops every priority from the document.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { chromium, test } from '@playwright/test'

import { startServer } from '../src/commands/serve.ts'
import { cspSafe } from './csp-wait.ts'
import { PRIORITY_DOC, priorityDoc } from './priority-fixture.ts'

interface Page {
  goto(url: string): Promise<unknown>
  setViewportSize(size: { width: number; height: number }): Promise<void>
  emulateMedia(opts: { colorScheme: 'light' | 'dark' }): Promise<void>
  evaluate<T>(fn: string): Promise<T>
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  screenshot(opts: {
    path: string
    clip?: { x: number; y: number; width: number; height: number }
  }): Promise<unknown>
  close(): Promise<void>
}

const SHOTS = process.env.PARLEY_SHOTS
const TAG = process.env.PARLEY_SHOTS_TAG ?? 'after'

test('question priority shots', async () => {
  test.skip(!SHOTS)
  test.setTimeout(300_000)
  const browser = (await chromium.launch()) as unknown as {
    newPage(): Promise<Page>
    close(): Promise<void>
  }
  const base = mkdtempSync(join(tmpdir(), 'parley-priority-shots-'))
  const dir = join(base, 'docs')
  mkdirSync(dir)
  mkdirSync(SHOTS!, { recursive: true })
  const doc =
    TAG === 'before'
      ? {
          ...priorityDoc,
          questions: priorityDoc.questions!.map(({ priority: _p, ...q }) => q),
        }
      : priorityDoc
  writeFileSync(join(dir, `${PRIORITY_DOC}.json`), JSON.stringify(doc))
  const server = startServer({ dir, port: 0, root: base })
  const port = await server.ready
  for (const width of [400, 1440])
    for (const theme of ['light', 'dark'] as const) {
      const page = cspSafe(await browser.newPage())
      await page.emulateMedia({ colorScheme: theme })
      await page.setViewportSize({ width, height: 800 })
      await page.goto(`http://127.0.0.1:${port}/d/${PRIORITY_DOC}`)
      await page.waitForFunction(
        `document.querySelector('#persist').textContent !== '…'`,
        undefined,
        { timeout: 45_000 },
      )
      await page.evaluate(`document.querySelector('#intro-close')?.click()`)
      // The conversation opens from its button; its tab picks the view.
      const view = (name: string) =>
        page.evaluate(
          `(() => { if (!document.body.classList.contains('right-open')) document.querySelector('#talk').click(); document.querySelector('[data-tab="${name}"]').click() })()`,
        )
      await view('questions')
      await sleep(400)
      await page.screenshot({ path: join(SHOTS!, `questions--${width}--${TAG}--${theme}.png`) })
      // The last card is the low-priority one: scroll it into view.
      await page.evaluate(`document.querySelector('#q-q-colour')?.scrollIntoView({ block: 'end' })`)
      await sleep(300)
      await page.screenshot({ path: join(SHOTS!, `questions-low--${width}--${TAG}--${theme}.png`) })
      await page.evaluate(
        `document.body.classList.contains('nav-open') || document.querySelector('#thumb').click()`,
      )
      await sleep(400)
      const box = await page.evaluate<{ x: number; y: number; width: number; height: number }>(
        `(() => { const r = document.querySelector('#nav').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: Math.min(r.height, 300) }; })()`,
      )
      await page.screenshot({
        path: join(SHOTS!, `contents--${width}--${TAG}--${theme}.png`),
        clip: box,
      })
      await page.close()
    }
  await server.close()
  await browser.close()
  rmSync(base, { recursive: true, force: true })
})
