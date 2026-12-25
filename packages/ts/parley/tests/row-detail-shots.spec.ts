/**
 * Shots of a table row's details at 400 and 1440 px, light and dark, with the failing e2e row of the
 * PR checks example selected. Runs only with PARLEY_SHOTS=<folder>; PARLEY_SHOTS_TAG names the
 * shots (default `after`; run it on the old code with `before`). It imports nothing the old code
 * lacks. With `after` it also shoots a `fields`-layout record with its row selected.
 */
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { chromium, test } from '@playwright/test'

import { startServer } from '../src/commands/serve.ts'
import { cspSafe } from './csp-wait.ts'
import { FIELDS } from './row-detail-fixture.ts'

const SHOTS = process.env.PARLEY_SHOTS
const TAG = process.env.PARLEY_SHOTS_TAG ?? 'after'

test('row detail shots', async () => {
  test.skip(!SHOTS)
  test.setTimeout(90_000)
  const base = mkdtempSync(join(tmpdir(), 'parley-row-shots-'))
  copyFileSync(
    join(import.meta.dirname, '..', 'examples', 'process', 'pr-checks.json'),
    join(base, 'pr-checks.json'),
  )
  writeFileSync(join(base, 'fields.json'), JSON.stringify(FIELDS))
  const server = startServer({ dir: base, port: 0, root: base })
  const port = await server.ready
  const browser = await chromium.launch()
  mkdirSync(SHOTS!, { recursive: true })
  try {
    for (const width of [400, 1440])
      for (const theme of ['light', 'dark'] as const) {
        const page = cspSafe(
          await browser.newPage({ viewport: { width, height: 900 }, colorScheme: theme }),
        )
        await page.goto(`http://127.0.0.1:${port}/d/pr-checks`)
        await page.waitForFunction(`document.querySelector('#persist').textContent !== '…'`)
        await page.locator('tr[data-node="t-e2e"] th').first().click()
        await page.waitForFunction(`!!document.querySelector('#more-t-e2e[open]')`)
        await page.evaluate(
          `document.querySelector('[data-block="tests"]').scrollIntoView({ block: 'start' })`,
        )
        // Let the fold's arrow finish turning.
        await sleep(300)
        await page.screenshot({ path: join(SHOTS!, `row-detail--${width}--${theme}--${TAG}.png`) })
        await page.close()
        if (TAG !== 'after') continue
        const fields = cspSafe(
          await browser.newPage({ viewport: { width, height: 600 }, colorScheme: theme }),
        )
        await fields.goto(`http://127.0.0.1:${port}/d/fields`)
        await fields.waitForFunction(`document.querySelector('#persist').textContent !== '…'`)
        await fields.locator('dl[data-node="f1"] dt').first().click()
        await fields.waitForFunction(`!!document.querySelector('#more-f1[open]')`)
        await sleep(300)
        await fields.screenshot({ path: join(SHOTS!, `row-detail-fields--${width}--${theme}.png`) })
        await fields.close()
      }
  } finally {
    await browser.close()
    await server.close()
    rmSync(base, { recursive: true, force: true })
  }
})
