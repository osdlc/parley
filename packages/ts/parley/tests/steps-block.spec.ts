/**
 * A `steps` block in a real browser: Next and Prev with the "n of m" counter, Left and Right with
 * focus inside the block, the buttons disabled at the ends without losing focus, and a region node
 * in a hidden frame showing that frame when it is selected. Runs under `@playwright/test`; a
 * missing Chromium fails the run.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium, expect, test, type Browser, type Page } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import { cspSafe } from './csp-wait.ts'

const px = (fill: string) =>
  `data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22200%22 height=%22100%22%3E%3Crect width=%22200%22 height=%22100%22 fill=%22${fill}%22/%3E%3C/svg%3E`

test.describe('a steps block', () => {
  let base: string
  let server: Server
  let port: number
  let browser: Browser

  test.beforeAll(async () => {
    browser = await chromium.launch()
    base = mkdtempSync(join(tmpdir(), 'parley-steps-'))
    writeFileSync(
      join(base, 'flow.json'),
      JSON.stringify({
        id: 'flow',
        title: 'Flow',
        created: '2026-11-19',
        blocks: [
          {
            type: 'steps',
            id: 'checkout',
            frames: [
              { id: 'cart', src: px('%23888'), alt: 'The cart', caption: 'The cart' },
              {
                id: 'pay',
                src: px('%23468'),
                alt: 'The payment form',
                caption: 'Payment',
                regions: [{ id: 'card', title: 'Card', box: { x: 0.1, y: 0.1, w: 0.4, h: 0.4 } }],
              },
              { id: 'done', src: px('%23484'), alt: 'The receipt', caption: 'Done' },
            ],
          },
        ],
      }),
    )
    server = startServer({ dir: base, port: 0 })
    port = await server.ready
  })
  test.afterAll(async () => {
    await browser?.close()
    await server?.close()
    rmSync(base, { recursive: true, force: true })
  })

  const open = async (): Promise<Page> => {
    const page = cspSafe(await browser.newPage({ viewport: { width: 1280, height: 900 } }))
    await page.goto(`http://127.0.0.1:${port}/d/flow`)
    await page.waitForSelector('.steps.js')
    return page
  }
  const shown = (page: Page) => page.locator('.steps-frame.cur [data-node]').first()

  test('Next and Prev walk the frames and the counter follows', async () => {
    const page = await open()
    await expect(page.locator('.steps-n')).toHaveText('1 of 3')
    await expect(shown(page)).toHaveAttribute('data-node', 'checkout.cart')
    await expect(page.locator('.steps-frame.cur')).toHaveCount(1)
    await page.locator('.steps-next').click()
    await expect(page.locator('.steps-n')).toHaveText('2 of 3')
    await expect(shown(page)).toHaveAttribute('data-node', 'checkout.pay')
    await page.locator('.steps-prev').click()
    await expect(shown(page)).toHaveAttribute('data-node', 'checkout.cart')
    await page.close()
  })

  test('the arrow keys move with focus inside, and the ends keep focus', async () => {
    const page = await open()
    await page.locator('.steps').focus()
    await page.keyboard.press('ArrowRight')
    await expect(page.locator('.steps-n')).toHaveText('2 of 3')
    await page.keyboard.press('ArrowLeft')
    await expect(page.locator('.steps-prev')).toBeDisabled()
    // Focused on Next, walk to the end: Next goes disabled and focus moves to Prev.
    await page.locator('.steps-next').focus()
    await page.keyboard.press('Enter')
    await page.keyboard.press('Enter')
    await expect(page.locator('.steps-n')).toHaveText('3 of 3')
    await expect(page.locator('.steps-next')).toBeDisabled()
    await expect(page.locator('.steps-prev')).toBeFocused()
    await page.keyboard.press('ArrowLeft')
    await expect(page.locator('.steps-n')).toHaveText('2 of 3')
    await page.close()
  })

  test('selecting a region in a hidden frame shows that frame', async () => {
    const page = await open()
    await expect(page.locator('.steps-n')).toHaveText('1 of 3')
    // A link to a region on the second frame selects it, which shows that frame.
    await page.evaluate(`location.hash = 'checkout.pay.card'`)
    await expect(shown(page)).toHaveAttribute('data-node', 'checkout.pay')
    await expect(page.locator('.steps-n')).toHaveText('2 of 3')
    await page.close()
  })
})
