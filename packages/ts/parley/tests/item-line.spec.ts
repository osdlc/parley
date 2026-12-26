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
