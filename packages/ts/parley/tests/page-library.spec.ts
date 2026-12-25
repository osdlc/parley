/**
 * The page library in a browser: a host page imports the built `dist/page.js`, checks a document
 * and renders it static into an iframe. The page makes no request, and its answers export as the
 * answers file. Needs `pnpm run build` (moon's `test` runs it first).
 */
import { existsSync, readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'

import { chromium, expect, test } from '@playwright/test'

import { showQuestions, showStatus } from './panes.ts'

const PAGE_JS = join(import.meta.dirname, '..', 'dist', 'page.js')
const DOC = {
  id: 'pick-a-cache',
  title: 'Which cache should the orders API use?',
  created: '2026-10-18',
  blocks: [{ id: 'why', type: 'prose', text: 'Order reads take 900 ms at peak.' }],
  questions: [
    {
      id: 'cache',
      prompt: 'Which cache should we use?',
      kind: 'single',
      recommended: 'redis',
      options: [
        { id: 'redis', title: 'Redis', detail: 'We already run it for sessions.' },
        { id: 'memory', title: 'In-process memory', detail: 'Each server keeps its own copy.' },
      ],
    },
  ],
}
const HOST = `<!doctype html><meta charset="utf-8"><title>host</title>
<iframe id="review" style="width:1200px;height:800px"></iframe>
<script type="module">
  import { checkDoc, renderDoc } from '/page.js'
  const doc = ${JSON.stringify(DOC)}
  window.problems = checkDoc(doc, doc.id)
  document.getElementById('review').srcdoc = renderDoc(doc, undefined, { static: true })
</script>`

test('the built page library checks and renders a static page in a browser', async () => {
  test.setTimeout(60_000)
  if (!existsSync(PAGE_JS)) throw new Error('no dist/page.js: run pnpm run build first')
  const requests: string[] = []
  const server: Server = createServer((req, res) => {
    requests.push(req.url ?? '')
    if (req.url === '/') res.writeHead(200, { 'content-type': 'text/html' }).end(HOST)
    else if (req.url === '/page.js')
      res.writeHead(200, { 'content-type': 'text/javascript' }).end(readFileSync(PAGE_JS))
    else res.writeHead(404).end()
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  const browser = await chromium.launch()
  try {
    const host = await browser.newPage()
    const errors: string[] = []
    host.on('pageerror', (e) => errors.push(String(e)))
    await host.goto(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)
    await host.waitForFunction('Array.isArray(window.problems)')
    expect(await host.evaluate('window.problems')).toEqual([])

    const frame = host.frameLocator('#review')
    const review = host.frames().find((f) => f !== host.mainFrame())!
    await expect(frame.locator('body.static')).toHaveCount(1)
    await expect(frame.locator('#persist')).toHaveText('saved in this browser')
    await showQuestions(review)
    await frame.locator('input[data-question="cache"][value="memory"]').check()
    await showStatus(review)
    await frame.locator('#export').click()
    const exported = JSON.parse(await frame.locator('#export-text').inputValue()) as {
      doc: string
      choices: Record<string, { selected: string[] }>
    }
    expect(exported.doc).toBe('pick-a-cache')
    expect(exported.choices['cache']?.selected).toEqual(['memory'])
    // A static page calls no server: the host page and the library are the only requests.
    expect(requests.filter((u) => u !== '/favicon.ico')).toEqual(['/', '/page.js'])
    expect(errors).toEqual([])
  } finally {
    await browser.close()
    server.close()
  }
})
