/**
 * Shots of blocking questions: the Questions tab with the meter, and the Finish review sheet, at
 * 400 and 1440 px, light and dark. Runs only with PARLEY_SHOTS=<folder>. PARLEY_SHOTS_TAG=before
 * is run in a checkout of the base branch, which does not know `blocking`, so it drops every
 * priority from the document.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { chromium, test } from '@playwright/test'

import { startServer } from '../src/commands/serve.ts'
import { cspSafe } from './csp-wait.ts'
import { BLOCKING_DOC, blockingDoc } from './priority-fixture.ts'

interface Page {
  goto(url: string): Promise<unknown>
  setViewportSize(size: { width: number; height: number }): Promise<void>
  emulateMedia(opts: { colorScheme: 'light' | 'dark' }): Promise<void>
  evaluate<T>(fn: string): Promise<T>
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  screenshot(opts: { path: string }): Promise<unknown>
  close(): Promise<void>
}

const SHOTS = process.env.PARLEY_SHOTS
const TAG = process.env.PARLEY_SHOTS_TAG ?? 'after'

test('blocking question shots', async () => {
  test.skip(!SHOTS)
  test.setTimeout(300_000)
  const browser = (await chromium.launch()) as unknown as {
    newPage(): Promise<Page>
    close(): Promise<void>
  }
  const base = mkdtempSync(join(tmpdir(), 'parley-blocking-shots-'))
  const dir = join(base, 'docs')
  mkdirSync(dir)
  mkdirSync(SHOTS!, { recursive: true })
  const doc =
    TAG === 'before'
      ? { ...blockingDoc, questions: blockingDoc.questions!.map(({ priority: _p, ...q }) => q) }
      : blockingDoc
  writeFileSync(join(dir, `${BLOCKING_DOC}.json`), JSON.stringify(doc))
  const server = startServer({ dir, port: 0, root: base })
  const port = await server.ready
  for (const width of [400, 1440])
    for (const theme of ['light', 'dark'] as const) {
      const page = cspSafe(await browser.newPage())
      await page.emulateMedia({ colorScheme: theme })
      await page.setViewportSize({ width, height: 800 })
      await page.goto(`http://127.0.0.1:${port}/d/${BLOCKING_DOC}`)
      await page.waitForFunction(
        `document.querySelector('#persist').textContent !== '…'`,
        undefined,
        { timeout: 45_000 },
      )
      await page.evaluate(`document.querySelector('#intro-close')?.click()`)
      const phone = `document.querySelector('.tabbar').getClientRects().length > 0`
      await page.evaluate(
        `(${phone} ? document.querySelector('[data-view="questions"]') : document.querySelector('[data-tab="questions"]'))?.click()`,
      )
      await sleep(400)
      await page.screenshot({ path: join(SHOTS!, `questions--${width}--${TAG}--${theme}.png`) })
      await page.evaluate(`document.querySelector('#finish').click()`)
      await sleep(400)
      await page.screenshot({ path: join(SHOTS!, `finish--${width}--${TAG}--${theme}.png`) })
      await page.close()
    }
  await server.close()
  await browser.close()
  rmSync(base, { recursive: true, force: true })
})
