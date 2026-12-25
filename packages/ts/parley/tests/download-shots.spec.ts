/**
 * Shots of Settings with the download row at 1440 and 400 px, light and dark. Runs only with PARLEY_SHOTS=<folder>;
 * PARLEY_SHOTS_TAG names the shots (default `after`). Tag `before` hides the download row, which is
 * how Settings looked without it.
 */
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { chromium, test } from '@playwright/test'

import { startServer } from '../src/commands/serve.ts'
import { cspSafe } from './csp-wait.ts'
import { pressIn } from './panes.ts'

const SHOTS = process.env.PARLEY_SHOTS
const TAG = process.env.PARLEY_SHOTS_TAG ?? 'after'
const ID = 'orders-design-review'

test('download shots', async () => {
  test.skip(!SHOTS)
  test.setTimeout(300_000)
  const browser = await chromium.launch()
  const base = mkdtempSync(join(tmpdir(), 'parley-dl-shots-'))
  const dir = join(base, 'docs')
  mkdirSync(dir)
  mkdirSync(SHOTS!, { recursive: true })
  copyFileSync(
    join(import.meta.dirname, '..', 'examples', 'sql', `${ID}.json`),
    join(dir, `${ID}.json`),
  )
  const server = startServer({ dir, port: 0, root: base })
  const port = await server.ready
  for (const width of [1440, 400])
    for (const theme of ['light', 'dark']) {
      const page = cspSafe(await browser.newPage())
      await page.setViewportSize({ width, height: 900 })
      await page.goto(`http://127.0.0.1:${port}/d/${ID}`)
      await page.waitForFunction(
        `document.querySelector('#persist').textContent !== '…'`,
        undefined,
        { timeout: 45_000 },
      )
      await page.evaluate(`document.querySelector('[data-theme-choice="${theme}"]').click()`)
      await pressIn(page, '#settings-btn')
      if (TAG === 'before')
        await page.evaluate(`document.querySelector('#copy-row').style.display = 'none'`)
      await sleep(300)
      await page.screenshot({ path: join(SHOTS!, `settings--${width}--${theme}--${TAG}.png`) })
      await page.close()
    }
  await browser.close()
  await server.close()
  rmSync(base, { recursive: true, force: true })
})
