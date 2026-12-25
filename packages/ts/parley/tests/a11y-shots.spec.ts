/**
 * Shots of the accessibility changes, at 400 and 1440 px, light and dark: the header (button and text
 * contrast), an item focused with `j`, the save pill's states, the index and the diff example.
 * Runs only with PARLEY_SHOTS=<folder>; PARLEY_SHOTS_TAG names the shots (default `after`; run
 * it on the old code with `before`). It imports nothing the old code lacks. Each shot logs the
 * header's height.
 */
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { chromium, test } from '@playwright/test'

import { startServer } from '../src/commands/serve.ts'
import { cspSafe } from './csp-wait.ts'

interface Page {
  goto(url: string): Promise<unknown>
  setViewportSize(size: { width: number; height: number }): Promise<void>
  emulateMedia(opts: { colorScheme: 'light' | 'dark' }): Promise<void>
  keyboard: { press(key: string): Promise<void> }
  evaluate<T>(fn: string): Promise<T>
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  screenshot(opts: { path: string }): Promise<unknown>
  close(): Promise<void>
}

const SHOTS = process.env.PARLEY_SHOTS
const TAG = process.env.PARLEY_SHOTS_TAG ?? 'after'
const EXAMPLES = join(import.meta.dirname, '..', 'examples')
const DESIGN = 'orders-design-review'

test('accessibility shots', async () => {
  test.skip(!SHOTS)
  test.setTimeout(300_000)
  const browser = (await chromium.launch()) as unknown as {
    newPage(): Promise<Page>
    close(): Promise<void>
  }
  const base = mkdtempSync(join(tmpdir(), 'parley-a11y-shots-'))
  const dir = join(base, 'docs')
  mkdirSync(dir)
  mkdirSync(SHOTS!, { recursive: true })
  copyFileSync(join(EXAMPLES, 'code', 'review-diff.json'), join(dir, 'review-diff.json'))
  copyFileSync(join(EXAMPLES, 'sql', `${DESIGN}.json`), join(dir, `${DESIGN}.json`))
  copyFileSync(join(EXAMPLES, 'sql', 'orders-schema.json'), join(dir, 'orders-schema.json'))
  // A broken answers file: the server refuses saves and the page says why.
  writeFileSync(join(dir, 'orders-schema.answers.json'), '{ "doc": ')
  const server = startServer({ dir, port: 0, root: base })
  const port = await server.ready
  async function open(path: string, width: number, theme: 'light' | 'dark') {
    // A new page is a new browser context: nothing stored, so this is a first visit.
    const page = cspSafe(await browser.newPage())
    await page.emulateMedia({ colorScheme: theme })
    await page.setViewportSize({ width, height: 800 })
    await page.goto(`http://127.0.0.1:${port}${path}`)
    if (path !== '/')
      await page.waitForFunction(
        `document.querySelector('#persist').textContent !== '…'`,
        undefined,
        {
          timeout: 45_000,
        },
      )
    await sleep(300)
    return page
  }
  async function shot(page: Page, name: string, width: number, theme: string) {
    const h = await page.evaluate<number>(`document.querySelector('.top')?.offsetHeight ?? 0`)
    process.stdout.write(`${name} ${width} ${theme} ${TAG}: header ${h}px\n`)
    await page.screenshot({ path: join(SHOTS!, `${name}--${width}--${theme}--${TAG}.png`) })
  }

  for (const width of [400, 1440])
    for (const theme of ['light', 'dark'] as const) {
      let page = await open(`/d/${DESIGN}`, width, theme)
      await shot(page, 'header', width, theme)
      // j twice: the second item is selected, and focused once j moves focus.
      await page.evaluate(`document.querySelector('#intro-close')?.click()`)
      await page.keyboard.press('j')
      await page.keyboard.press('j')
      await sleep(400)
      await shot(page, 'focus', width, theme)
      // Saved in this browser: the server dot and the browser mark differ by more than colour.
      await page.evaluate(
        `(() => { const p = document.querySelector('#persist'); p.textContent = 'saved in this browser'; p.title = 'Where answers are saved: saved in this browser'; p.classList.add('local'); })()`,
      )
      await shot(page, 'pill-local', width, theme)
      await page.close()

      page = await open('/d/orders-schema', width, theme)
      await page.waitForFunction(
        `document.querySelector('#persist').classList.contains('broken')`,
        undefined,
        {
          timeout: 45_000,
        },
      )
      await shot(page, 'pill-broken', width, theme)
      await page.close()

      page = await open('/', width, theme)
      await shot(page, 'index', width, theme)
      await page.close()

      page = await open('/d/review-diff', width, theme)
      await page.evaluate(`document.querySelector('#intro-close')?.click()`)
      await page.evaluate(
        `document.querySelector('#left .dfile, #left .udiff')?.scrollIntoView({ block: 'start' })`,
      )
      await sleep(200)
      await shot(page, 'diff', width, theme)
      await page.close()
    }
  await browser.close()
  await server.close()
  rmSync(base, { recursive: true, force: true })
})
