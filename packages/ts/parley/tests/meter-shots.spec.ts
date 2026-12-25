/**
 * Shots of the question meter in the status island, at 400 and 1440 px, light and dark: the design
 * review (five questions, one answered, one asked back, the third current) and a document with 40
 * questions; the legend its ? button opens; and the counts on the contents rows (open questions, threads). Runs only with PARLEY_SHOTS=<folder>; PARLEY_SHOTS_TAG names the shots (default
 * `after`; run it on the old code with `before`). It imports nothing the old code lacks.
 */
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { chromium, test } from '@playwright/test'

import { startServer } from '../src/commands/serve.ts'
import { cspSafe } from './csp-wait.ts'
import { DESIGN, designAnswers, manyQuestions } from './meter-fixture.ts'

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
const EXAMPLES = join(import.meta.dirname, '..', 'examples')

test('question meter shots', async () => {
  test.skip(!SHOTS)
  test.setTimeout(300_000)
  const browser = (await chromium.launch()) as unknown as {
    newPage(): Promise<Page>
    close(): Promise<void>
  }
  const base = mkdtempSync(join(tmpdir(), 'parley-meter-shots-'))
  const dir = join(base, 'docs')
  mkdirSync(dir)
  mkdirSync(SHOTS!, { recursive: true })
  copyFileSync(join(EXAMPLES, 'sql', `${DESIGN}.json`), join(dir, `${DESIGN}.json`))
  writeFileSync(join(dir, `${DESIGN}.answers.json`), JSON.stringify(designAnswers()))
  const many = manyQuestions(JSON.parse(readFileSync(join(dir, `${DESIGN}.json`), 'utf8')), 40)
  writeFileSync(join(dir, `${many.doc.id}.json`), JSON.stringify(many.doc))
  writeFileSync(join(dir, `${many.doc.id}.answers.json`), JSON.stringify(many.answers))
  const server = startServer({ dir, port: 0, root: base })
  const port = await server.ready

  for (const width of [400, 1440])
    for (const theme of ['light', 'dark'] as const)
      for (const [name, id, current] of [
        ['meter', DESIGN, 'q-rank-fn'],
        ['meter-40', many.doc.id, 'q-12'],
      ] as const) {
        const page = cspSafe(await browser.newPage())
        await page.emulateMedia({ colorScheme: theme })
        await page.setViewportSize({ width, height: 800 })
        await page.goto(`http://127.0.0.1:${port}/d/${id}`)
        await page.waitForFunction(
          `document.querySelector('#persist').textContent !== '…'`,
          undefined,
          { timeout: 45_000 },
        )
        await page.evaluate(`document.querySelector('#intro-close')?.click()`)
        // The current question: what clicking its segment marks. The pane it opens is closed again
        // and the status island opened, so the shot is of the meter as it reads.
        await page.evaluate(
          `document.querySelector('.qseg[data-nav-question="${current}"]').click()`,
        )
        await page.evaluate(
          `document.querySelector('[data-toggle="right"][aria-expanded="true"]')?.click()`,
        )
        await page.evaluate(
          `document.querySelector('#island-more').hidden && document.querySelector('#island-bar').click()`,
        )
        await sleep(400)
        const h = await page.evaluate<number>(
          `document.querySelector('#island').getBoundingClientRect().bottom`,
        )
        await page.screenshot({
          path: join(SHOTS!, `${name}--${width}--${theme}--${TAG}.png`),
          clip: { x: 0, y: 0, width, height: h + 8 },
        })
        if (name === 'meter' && TAG === 'after') {
          // The legend the ? beside the meter opens; it is new, so it has no before shot.
          await page.evaluate(`document.querySelector('#qbar-help').click()`)
          await sleep(200)
          await page.screenshot({
            path: join(SHOTS!, `legend--${width}--${theme}--${TAG}.png`),
            clip: { x: 0, y: 0, width, height: 320 },
          })
          await page.evaluate(`document.querySelector('#qbar-help').click()`)
        }
        if (name === 'meter') {
          // The contents pane, with its counts of open questions and threads.
          await page.evaluate(
            `document.querySelector('[data-toggle="nav"][aria-expanded="false"]')?.click()`,
          )
          await sleep(400)
          const r = await page.evaluate<{ x: number; y: number; width: number; height: number }>(
            `(() => { const r = document.querySelector('#nav').getBoundingClientRect(); return { x: r.x, y: r.y, width: Math.min(r.width, ${width}), height: Math.min(r.height, 520) }; })()`,
          )
          await page.screenshot({
            path: join(SHOTS!, `counts--${width}--${theme}--${TAG}.png`),
            clip: r,
          })
        }
        await page.close()
      }
  await server.close()
  await browser.close()
  rmSync(base, { recursive: true, force: true })
})
