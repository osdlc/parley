/**
 * Shots of the index at 1440 and 400 px, light and dark (the system theme). After only:
 * the "Waiting for you" filter, and the dark theme picked in Settings under a light system theme.
 * Runs only with PARLEY_SHOTS=<folder>; PARLEY_SHOTS_TAG names the shots (default `after`; run it
 * on the old code with `before`).
 */
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium, test } from '@playwright/test'

import { startServer } from '../src/commands/serve.ts'
import { writeFixture } from './index-fixture.ts'

const SHOTS = process.env.PARLEY_SHOTS
const TAG = process.env.PARLEY_SHOTS_TAG ?? 'after'

test('index shots', async () => {
  test.skip(!SHOTS)
  test.setTimeout(120_000)
  const browser = await chromium.launch()
  const dir = mkdtempSync(join(tmpdir(), 'parley-index-shots-'))
  mkdirSync(SHOTS!, { recursive: true })
  writeFixture(dir)
  const server = startServer({ dir, port: 0 })
  const port = await server.ready
  const shot = async (name: string, width: number, theme: 'light' | 'dark', path = '/') => {
    const page = await browser.newPage({ colorScheme: theme, viewport: { width, height: 900 } })
    await page.goto(`http://127.0.0.1:${port}${path}`)
    await page.screenshot({ path: join(SHOTS!, `${name}--${width}--${theme}--${TAG}.png`) })
    await page.close()
  }
  for (const width of [1440, 400])
    for (const theme of ['light', 'dark'] as const) await shot('index', width, theme)
  if (TAG === 'after') {
    await shot('filter', 1440, 'light', '/?show=you')
    const page = await browser.newPage({
      colorScheme: 'light',
      viewport: { width: 1440, height: 900 },
    })
    await page.goto(`http://127.0.0.1:${port}/`)
    await page.evaluate(`localStorage.setItem('parley:theme', 'dark')`)
    await page.reload()
    await page.screenshot({ path: join(SHOTS!, `settings-dark--1440--light--after.png`) })
    await page.close()
  }
  await server.close()
  await browser.close()
  rmSync(dir, { recursive: true, force: true })
})
