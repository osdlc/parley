/**
 * Keep and Drop toggles in a real browser: a document with `keep: true` shows them on each
 * keepable item, a press saves to the answers file, a second press on the active button clears it,
 * and the choice shows again after a live swap of the document and after a reload. Runs under
 * `@playwright/test`; a missing Chromium fails the run.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium, expect, test, type Browser, type Page } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import { cspSafe } from './csp-wait.ts'

const px = (fill: string) =>
  `data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22200%22 height=%22100%22%3E%3Crect width=%22200%22 height=%22100%22 fill=%22${fill}%22/%3E%3C/svg%3E`

const doc = (caption: string, keep = true) => ({
  id: 'kept',
  title: 'Kept',
  created: '2026-11-21',
  ...(keep ? { keep } : {}),
  blocks: [
    { id: 'logo', type: 'figure', src: px('%23888'), alt: 'Logo', caption },
    {
      id: 'ux-1',
      type: 'finding',
      ref: 'UX-1',
      summary: 'Hidden button',
      severity: 'blocker',
      evidence: [{ id: 'cart', src: px('%23468'), alt: 'Cart' }],
    },
  ],
})

test.describe('keep or drop', () => {
  let base: string
  let server: Server
  let port: number
  let browser: Browser

  test.beforeAll(async () => {
    browser = await chromium.launch()
    base = mkdtempSync(join(tmpdir(), 'parley-keep-'))
    writeFileSync(join(base, 'kept.json'), JSON.stringify(doc('First')))
    writeFileSync(join(base, 'plain.json'), JSON.stringify({ ...doc('Plain', false), id: 'plain' }))
    server = startServer({ dir: base, port: 0 })
    port = await server.ready
  })
  test.afterAll(async () => {
    await browser?.close()
    await server?.close()
    rmSync(base, { recursive: true, force: true })
  })

  const open = async (id = 'kept'): Promise<Page> => {
    const page = cspSafe(await browser.newPage({ viewport: { width: 1280, height: 900 } }))
    await page.goto(`http://127.0.0.1:${port}/d/${id}`)
    await page.waitForSelector('#left [data-node]')
    return page
  }
  const bar = (page: Page, id: string) => page.locator(`.keep-bar[data-keep-for="${id}"]`)
  const btn = (page: Page, id: string, s: string) => bar(page, id).locator(`[data-keep-set="${s}"]`)
  const saved = (id: string): string | undefined => {
    try {
      const a = JSON.parse(readFileSync(join(base, 'kept.answers.json'), 'utf8'))
      return a.checks?.[id]?.state
    } catch {
      return undefined
    }
  }

  test('a document without keep shows no toggles', async () => {
    const page = await open('plain')
    await expect(page.locator('.keep-bar')).toHaveCount(0)
    await page.close()
  })

  test('a press saves, a second press clears, and the buttons are labelled toggles', async () => {
    const page = await open()
    await expect(page.locator('.keep-bar')).toHaveCount(3)
    await expect(btn(page, 'logo', 'keep')).toHaveAttribute('aria-pressed', 'false')
    await btn(page, 'logo', 'keep').focus()
    await page.keyboard.press('Enter')
    await expect(btn(page, 'logo', 'keep')).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => saved('logo')).toBe('keep')
    await btn(page, 'logo', 'drop').click()
    await expect(btn(page, 'logo', 'keep')).toHaveAttribute('aria-pressed', 'false')
    await expect(btn(page, 'logo', 'drop')).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => saved('logo')).toBe('drop')
    await btn(page, 'logo', 'drop').click()
    await expect.poll(() => saved('logo')).toBe('unset')
    await btn(page, 'ux-1.cart', 'keep').click()
    await expect.poll(() => saved('ux-1.cart')).toBe('keep')
    await page.close()
  })

  test('the choice survives a live swap of the document and a reload', async () => {
    const page = await open()
    await btn(page, 'ux-1', 'drop').click()
    await expect.poll(() => saved('ux-1')).toBe('drop')
    writeFileSync(join(base, 'kept.json'), JSON.stringify(doc('Second')))
    await expect(page.locator('figcaption', { hasText: 'Second' })).toBeVisible()
    await expect(page.locator('.keep-bar')).toHaveCount(3)
    await expect(btn(page, 'ux-1', 'drop')).toHaveAttribute('aria-pressed', 'true')
    await expect(btn(page, 'ux-1.cart', 'keep')).toHaveAttribute('aria-pressed', 'true')
    await page.reload()
    await page.waitForSelector('.keep-bar')
    await expect(btn(page, 'ux-1', 'drop')).toHaveAttribute('aria-pressed', 'true')
    await page.close()
  })
})
