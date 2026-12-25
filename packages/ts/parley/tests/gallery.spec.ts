/**
 * The block gallery (`scripts/gallery.ts`) shows every block type in the catalogue, in light and
 * dark, with its data and field reference; a new type appears with no change to the gallery. The
 * reviewer's view (comments, a choice) shows, `check`'s messages show for a rejected case, and an
 * edit re-renders the page. With PARLEY_SHOTS=<folder> it also saves shots; PARLEY_SHOTS_TAG names
 * them (default `after`).
 */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

import { chromium, expect, test } from '@playwright/test'

import { BLOCK_TYPES } from '../src/blocks/index.ts'
import { CATALOGUE } from '../src/lib/catalogue.ts'
import { startGallery, type Gallery } from '../scripts/gallery.ts'

const SHOTS = process.env.PARLEY_SHOTS
const TAG = process.env.PARLEY_SHOTS_TAG ?? 'after'

let gallery: Gallery
test.beforeAll(async () => {
  gallery = await startGallery({ port: 0 })
})
test.afterAll(async () => {
  await gallery.close()
})

test('every catalogue type has a section with a light and a dark page', async () => {
  test.setTimeout(60_000)
  const browser = await chromium.launch()
  const page = await browser.newPage()
  await page.goto(`${gallery.url}/`)
  const types = await page
    .locator('section.type')
    .evaluateAll((els) => els.map((e) => e.getAttribute('data-type')))
  expect(types.sort()).toEqual(Object.keys(CATALOGUE).sort())
  expect(types.sort()).toEqual([...BLOCK_TYPES].sort())
  for (const type of types) {
    const section = page.locator(`section[data-type="${type}"]`)
    // The catalogue example, its review and the edge cases all have both themes.
    for (const theme of ['light', 'dark'])
      expect(
        await section
          .locator(`article[data-case="${type}--example"] iframe[data-theme="${theme}"]`)
          .count(),
      ).toBe(1)
    expect(await section.locator('details summary', { hasText: 'Fields' }).count()).toBe(1)
    expect(await section.locator('details summary', { hasText: 'JSON Schema' }).count()).toBe(1)
    expect(await section.locator('article').count()).toBeGreaterThanOrEqual(3)
  }
  await browser.close()
})

test('frames render the block in the theme asked for, with the reviewer view on the review case', async () => {
  test.setTimeout(90_000)
  const browser = await chromium.launch()
  const theme = async (t: string) => {
    const p = await browser.newPage()
    await p.goto(`${gallery.url}/d/matrix--example?theme=${t}`)
    await p.waitForSelector('[data-block="support"]')
    return p
  }
  for (const t of ['light', 'dark']) {
    const p = await theme(t)
    expect(await p.evaluate('document.documentElement.dataset.theme || "system"')).toBe(t)
    await p.close()
  }
  const review = await browser.newPage()
  await review.goto(`${gallery.url}/d/matrix--reviewed?theme=light`)
  await review.waitForSelector('[data-block="support"]')
  await expect(
    review.getByText('Is this the right level of detail for the reader?').first(),
  ).toBeAttached({ timeout: 30_000 })
  await browser.close()
})

test('a rejected case shows check messages and an edit re-renders the page', async () => {
  test.setTimeout(90_000)
  const browser = await chromium.launch()
  const page = await browser.newPage()
  await page.goto(`${gallery.url}/`)
  const art = page.locator('article[data-case="prose--empty"]')
  await expect(art).toHaveAttribute('data-state', 'rejected')
  await expect(art.locator('.msgs li').first()).toContainText('`text` is required')
  await art.locator('summary').click()
  await art
    .locator('textarea')
    .fill(JSON.stringify({ id: 'intro', type: 'prose', text: 'Now it has words.' }))
  await expect(art).toHaveAttribute('data-state', 'ok', { timeout: 15_000 })
  await expect(art.locator('.msgs li').first()).toContainText('check passes')
  const frame = art.frameLocator('iframe[data-theme="light"]')
  await expect(frame.getByText('Now it has words.').first()).toBeAttached({ timeout: 30_000 })
  // A second edit that fails check keeps the last page and shows the message.
  await art.locator('textarea').fill(JSON.stringify({ id: 'intro', type: 'prose' }))
  await expect(art.locator('.msgs li').first()).toContainText('`text` is required', {
    timeout: 15_000,
  })
  await browser.close()
})

test('shots', async () => {
  test.skip(!SHOTS)
  test.setTimeout(240_000)
  mkdirSync(SHOTS!, { recursive: true })
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  const shot = (name: string) =>
    page.screenshot({ path: join(SHOTS!, `${name}--${TAG}.png`), fullPage: false })
  await page.goto(`${gallery.url}/`)
  await shot('index')
  for (const [type, c] of [
    ['matrix', 'example'],
    ['matrix', 'reviewed'],
    ['table', 'many'],
    ['prose', 'empty'],
    ['tradeoffs', 'long'],
  ] as const) {
    const art = page.locator(`article[data-case="${type}--${c}"]`)
    await art.scrollIntoViewIfNeeded()
    await page.waitForTimeout(2500)
    await art.screenshot({ path: join(SHOTS!, `${type}-${c}--${TAG}.png`) })
  }
  await browser.close()
})
