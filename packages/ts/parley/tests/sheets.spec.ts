/**
 * Every sheet behaves the same: a head with its title and one close button, the focus inside, Tab
 * that stays inside, and Esc, the close button or a press outside, each giving the focus back.
 */
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { type Browser, chromium, expect, type Page, test } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import { cspSafe } from './csp-wait.ts'
import { pressIn } from './panes.ts'

const DOC = 'orders-design-review'
let browser: Browser
let base: string
let server: Server
let port = 0
test.beforeAll(async () => {
  browser = await chromium.launch()
  base = mkdtempSync(join(tmpdir(), 'parley-sheets-'))
  copyFileSync(
    join(import.meta.dirname, '..', 'examples', 'sql', `${DOC}.json`),
    join(base, `${DOC}.json`),
  )
  writeFileSync(
    join(base, `${DOC}.answers.json`),
    JSON.stringify({ ...emptyAnswers(DOC), settings: { intro: '2026-12-01T00:00:00.000Z' } }),
  )
  server = startServer({ dir: base, port: 0 })
  port = await server.ready
})
test.afterAll(async () => {
  await server?.close()
  await browser?.close()
  rmSync(base, { recursive: true, force: true })
})

/** Each sheet, and what opens it. Export opens from Settings, which closes behind it. */
const SHEETS: [string, (page: Page) => Promise<void>][] = [
  ['finish-sheet', (p) => pressIn(p, '#finish')],
  ['settings', (p) => pressIn(p, '#settings-btn')],
  [
    'export-sheet',
    async (p) => {
      await pressIn(p, '#settings-btn')
      await p.click('#export')
    },
  ],
  ['me-sheet', (p) => pressIn(p, '#me')],
  ['share-sheet', (p) => pressIn(p, '#share')],
  ['keys', (p) => p.keyboard.press('?')],
]
const inside = (page: Page, id: string) =>
  page.evaluate<boolean>(`document.getElementById('${id}').contains(document.activeElement)`)

for (const [id, openIt] of SHEETS)
  for (const width of [1280, 390])
    test(`${id} at ${width}: one head, Tab stays, and each way out gives the focus back`, async () => {
      const page = cspSafe(await browser.newPage({ viewport: { width, height: 844 } })) as Page
      await page.goto(`http://127.0.0.1:${port}/d/${DOC}`)
      await page.waitForFunction(
        `document.querySelector('#persist').textContent === 'saved to server' && !document.querySelector('#me').hidden && !document.querySelector('#share').hidden`,
      )
      const sheet = page.locator(`#${id}`)
      const close = sheet.locator('.sheet-head .x-btn')
      for (const out of ['Escape', 'button', 'outside']) {
        await openIt(page)
        await expect(sheet).toBeVisible()
        await expect(close).toHaveAccessibleName('Close')
        expect(await inside(page, id)).toBe(true)
        for (const key of ['Tab', 'Shift+Tab'])
          for (let i = 0; i < 12; i++) {
            await page.keyboard.press(key)
            expect(await inside(page, id)).toBe(true)
          }
        // Its close button is in sight, at the head's right.
        const [c, s] = [
          (await close.boundingBox())!,
          (await sheet.locator('.sheet-body').boundingBox())!,
        ]
        // It holds the verdict, so its close button has its word too.
        if (id === 'finish-sheet') expect(c.width).toBeGreaterThan(50)
        else expect(c.width).toBe(28)
        expect(s.x + s.width - c.x - c.width).toBeLessThan(16)
        expect(c.y - s.y).toBeLessThan(16)
        if (out === 'Escape') await page.keyboard.press('Escape')
        else if (out === 'button') await close.click()
        else await page.mouse.click(4, 4)
        await expect(sheet).toBeHidden()
        await expect(page.locator('.sheet:not([hidden])')).toHaveCount(0)
        // To what opened it, or the button of the fold-out that now hides that; `?` came from the page.
        if (id !== 'keys')
          expect(await page.evaluate(`document.activeElement.id`)).toMatch(
            /^(island-bar|corner-btn)$/,
          )
      }
      await page.close()
    })
