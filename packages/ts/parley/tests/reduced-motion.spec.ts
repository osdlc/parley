/**
 * The scrolls the page makes by itself: smooth, but at once for a reader who asked the system for
 * reduced motion. Selecting the next item, and going from one question to another.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium, expect, test, type Browser } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import { cspSafe } from './csp-wait.ts'
import { BARS } from './panes.ts'

const DOC = {
  id: 'motion',
  title: 'Motion',
  created: '2026-10-23',
  blocks: [
    { type: 'prose', id: 'p1', title: 'One', text: 'First.' },
    { type: 'prose', id: 'p2', title: 'Two', text: 'Second.' },
    {
      type: 'question',
      id: 'asks',
      questions: [
        { id: 'q1', kind: 'text', prompt: 'First question?' },
        { id: 'q2', kind: 'text', prompt: 'Second question?' },
      ],
    },
  ],
}

let browser: Browser | undefined
let server: Server | undefined
let base = ''
let port = 0
test.beforeAll(async () => {
  browser = await chromium.launch()
  base = mkdtempSync(join(tmpdir(), 'parley-motion-'))
  writeFileSync(join(base, 'motion.json'), JSON.stringify(DOC))
  server = startServer({ dir: base, port: 0, root: base })
  port = await server.ready
})
test.afterAll(async () => {
  await browser?.close()
  await server?.close()
  if (base) rmSync(base, { recursive: true, force: true })
})

for (const [reducedMotion, want] of [
  ['reduce', 'auto'],
  ['no-preference', 'smooth'],
] as const)
  test(`with ${reducedMotion}, the page's own scrolls are ${want}`, async () => {
    const page = cspSafe(
      await browser!.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion }),
    )
    await page.addInitScript(BARS)
    // What each scroll asked for, in order.
    await page.addInitScript(
      `window.asked = []; for (const name of ['scrollIntoView', 'scrollTo']) { const was = Element.prototype[name]; Element.prototype[name] = function (o) { if (o && o.behavior) window.asked.push(o.behavior); return was.apply(this, arguments) } }`,
    )
    const asked = () => page.evaluate<string[]>(`window.asked.splice(0)`)
    await page.goto(`http://127.0.0.1:${port}/d/motion`)
    await page.waitForFunction(`document.querySelector('#persist').textContent !== '…'`)
    await asked()
    await page.keyboard.press('j')
    expect(await asked(), 'the next item').toContain(want)
    await page.click('#left .q-link[data-nav-question="q1"]')
    await asked()
    await page.click('#left .q-link[data-nav-question="q2"]')
    expect(await asked(), 'the next question').toEqual([want])
    await page.close()
  })
