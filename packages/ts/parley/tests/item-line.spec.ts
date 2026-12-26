/**
 * The Threads tab around the selected item: one line that names it (number, title, kind, Show in
 * page, Comment), its threads under that, and the new-thread form at the foot of the tab.
 */
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { type Browser, chromium, expect, type Page, test } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import { cspSafe } from './csp-wait.ts'

const EXAMPLES = join(import.meta.dirname, '../examples')
const DOCS = ['process/pr-review', 'sql/orders-design-review', 'ui/checkout-regions']

let browser: Browser
let base: string
let server: Server
let port = 0
test.beforeAll(async () => {
  browser = await chromium.launch()
  base = mkdtempSync(join(tmpdir(), 'parley-item-line-'))
  for (const d of DOCS)
    copyFileSync(join(EXAMPLES, `${d}.json`), join(base, `${d.split('/')[1]}.json`))
  server = startServer({ dir: base, port: 0 })
  port = await server.ready
})
test.afterAll(async () => {
  await browser?.close()
  await server?.close()
  rmSync(base, { recursive: true, force: true })
})

async function open(id: string, width = 1280, hash = ''): Promise<Page> {
  const page = cspSafe(await browser.newPage({ viewport: { width, height: 844 } })) as Page
  await page.goto(`http://127.0.0.1:${port}/d/${id}${hash}`)
  await page.waitForFunction(
    `document.querySelector('#persist')?.textContent === 'saved to server'`,
  )
  return page
}
const line = (page: Page) => page.getByRole('group', { name: 'On this item' })

test('one line names the selected item: its number, title and kind', async () => {
  const flow = await open('pr-review')
  await expect(line(flow)).toBeHidden()
  await flow.locator('#left svg [data-node]').nth(1).click()
  await expect(line(flow).locator('.more-n')).toHaveText('2')
  await expect(line(flow).locator('b')).toHaveText('Run affected checks')
  await expect(line(flow).locator('.chip')).toHaveText('action')
  // One row, and the item is not named a second time under it.
  expect((await line(flow).boundingBox())!.height).toBeLessThan(40)
  await expect(flow.locator('.node.on > .node-title')).toBeHidden()
  await flow.close()

  const rows = await open('orders-design-review')
  await rows.locator('#left [data-node="op-backfill"]').click()
  await expect(line(rows).locator('.more-n')).toHaveText(/^\d+$/)
  await expect(line(rows).locator('.chip')).toHaveCount(1)
  await rows.close()

  const figure = await open('checkout-regions')
  await figure.locator('#left .rg').nth(1).click()
  await expect(line(figure).locator('.more-n')).toHaveText('2')
  await expect(line(figure).locator('b')).toHaveText('Pay button')
  await figure.close()
})

for (const [width, hash] of [
  [1280, '#op-backfill'],
  [390, '#op-backfill'],
] as const)
  test(`the form opens at the foot of the tab, under the item and its threads, and all of it shows: ${width}`, async () => {
    const page = await open('orders-design-review', width, hash)
    await page.evaluate(`document.querySelector('#comment-here').click()`)
    const form = page.locator('#composer')
    await expect(form.locator('textarea')).toBeFocused()
    await expect(form.locator('#composer-label')).toContainText('New thread on')
    await expect
      .poll(async () => {
        const top = await line(page).boundingBox()
        const list = await page.locator('#right').boundingBox()
        const box = await form.boundingBox()
        const dock = await page.locator('#conv').boundingBox()
        return (
          !!top &&
          !!list &&
          !!box &&
          !!dock &&
          list.y >= top.y + top.height - 1 &&
          box.y >= list.y + list.height - 1 &&
          box.y + box.height <= dock.y + dock.height + 1
        )
      })
      .toBe(true)
    await expect(form.getByRole('button', { name: 'Send to agent' })).toBeInViewport({ ratio: 1 })
    // Sent, the thread is in the list over the form's place.
    await form.locator('textarea').fill('Is the batch size safe?')
    await form.getByRole('button', { name: 'Send to agent' }).click()
    await expect(form).toBeHidden()
    await expect(page.locator('#right')).toContainText('Is the batch size safe?')
    await page.close()
  })

test('in print the threads of the selected item keep its name over them', async () => {
  const page = await open('orders-design-review')
  await page.locator('#left [data-node="op-type"]').click()
  await page.keyboard.press('c')
  await page.locator('#composer textarea').fill('Which values?')
  await page.locator('#composer button[value="send"]').click()
  await expect(page.locator('#node-op-type .thread')).toHaveCount(1)
  await page.emulateMedia({ media: 'print' })
  await expect(line(page)).toBeHidden()
  await expect(page.locator('#node-op-type > .node-title')).toBeVisible()
  await page.close()
})
