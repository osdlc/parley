/**
 * Words selected inside a drawing: the comment button shows beside them, clear of the top chrome.
 * WebKit measures a selection in SVG text at the drawing's top, so with the drawing's top scrolled
 * out of view the button sat at the top of the page, under the status island.
 */
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { type BrowserType, chromium, expect, test, webkit } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import { cspSafe } from './csp-wait.ts'

const DOC = 'pr-review'
const AT = '2026-10-20T10:00:00.000Z'
type Box = { left: number; right: number; top: number; bottom: number }

let base: string
let server: Server
let port = 0
test.beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'parley-drawing-words-'))
  mkdirSync(join(base, 'docs'))
  copyFileSync(
    join(import.meta.dirname, '..', 'examples', 'process', `${DOC}.json`),
    join(base, 'docs', `${DOC}.json`),
  )
  writeFileSync(
    join(base, 'docs', `${DOC}.answers.json`),
    JSON.stringify({ ...emptyAnswers(DOC), settings: { intro: AT } }),
  )
  server = startServer({ dir: join(base, 'docs'), port: 0, root: base })
  port = await server.ready
})
test.afterAll(async () => {
  await server?.close()
  rmSync(base, { recursive: true, force: true })
})
test.describe.configure({ timeout: 45_000 })

const engines: [string, BrowserType][] = [
  ['webkit', webkit],
  ['chromium', chromium],
]
for (const [name, engine] of engines)
  test(`${name}: the button for words in a drawing's step shows beside the step`, async () => {
    const browser = await engine.launch()
    try {
      const page = cspSafe(
        await (await browser.newContext({ viewport: { width: 1280, height: 600 } })).newPage(),
      )
      await page.goto(`http://127.0.0.1:${port}/d/${DOC}`)
      await page.waitForFunction(
        `document.querySelector('#persist').textContent === 'saved to server'`,
      )
      // The last step, in the middle of the screen: the drawing's top is above it, out of view.
      const at = await page.evaluate<{ node: Box; drawing: number }>(`(() => {
        const node = [...document.querySelectorAll('#left g.fc-node')].pop();
        node.scrollIntoView({ block: 'center' });
        const words = node.querySelector('text.node-label').firstChild;
        getSelection().setBaseAndExtent(words, 0, words, 6);
        return { node: node.getBoundingClientRect().toJSON(), drawing: node.closest('svg').getBoundingClientRect().top };
      })()`)
      expect(at.drawing).toBeLessThan(0)
      const anno = page.locator('#anno')
      await expect(anno).toBeVisible()
      const button = (await anno.boundingBox())!
      const island = (await page.locator('#island-bar').boundingBox())!
      // Over the step, or no more than 40 px above or below it.
      expect(button.x + button.width).toBeGreaterThan(at.node.left)
      expect(button.x).toBeLessThan(at.node.right)
      expect(button.y + button.height).toBeGreaterThan(at.node.top - 40)
      expect(button.y).toBeLessThan(at.node.bottom + 40)
      expect(button.y).toBeGreaterThanOrEqual(island.y + island.height)
    } finally {
      await browser.close()
    }
  })
