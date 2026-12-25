/**
 * Shots of a matrix with linked cells and a question about a column, light and dark. Runs only with
 * PARLEY_SHOTS=<folder>; PARLEY_SHOTS_TAG names the shots (default `after`). With tag `before` the
 * cell links are dropped (the PR url sits in the reason as text), as the old code had to do.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium, test } from '@playwright/test'

import { startServer } from '../src/commands/serve.ts'
import { cspSafe } from './csp-wait.ts'

interface Page {
  goto(url: string): Promise<unknown>
  setViewportSize(size: { width: number; height: number }): Promise<void>
  evaluate<T>(fn: string): Promise<T>
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  screenshot(opts: { path: string }): Promise<unknown>
  close(): Promise<void>
}

const SHOTS = process.env.PARLEY_SHOTS
const TAG = process.env.PARLEY_SHOTS_TAG ?? 'after'
const PR = 'https://github.com/acme/shop/pull/3287'

test('matrix links shots', async () => {
  test.skip(!SHOTS)
  test.setTimeout(120_000)
  const browser = (await chromium.launch()) as unknown as {
    newPage(): Promise<Page>
    close(): Promise<void>
  }
  const base = mkdtempSync(join(tmpdir(), 'parley-matrix-shots-'))
  const dir = join(base, 'docs')
  mkdirSync(dir)
  mkdirSync(SHOTS!, { recursive: true })
  const before = TAG === 'before'
  const link = (href: string, reason: string) =>
    before ? { reason: `${reason} ${href}` } : { reason, href }
  writeFileSync(
    join(dir, 'demo.json'),
    JSON.stringify({
      id: 'demo',
      title: 'Library release tracker',
      created: '2026-10-21',
      questions: [
        {
          id: 'q-cut',
          kind: 'single',
          prompt: 'Cutover is late for the library. Wait for it or ship the app without it?',
          about: 'c-cut',
          options: [
            { id: 'wait', title: 'Wait for the cutover' },
            { id: 'ship', title: 'Ship the app without it' },
          ],
        },
      ],
      blocks: [
        {
          type: 'matrix',
          id: 'mx',
          title: 'Release status',
          rowsTitle: 'package',
          columnsTitle: 'step',
          rows: [
            { id: 'r-lib', title: 'lib', detail: 'The shared library.' },
            { id: 'r-app', title: 'app', detail: 'The app that uses it.' },
          ],
          columns: [
            { id: 'c-cut', title: 'Cutover' },
            { id: 'c-pub', title: 'Publish' },
          ],
          cells: [
            {
              row: 'r-lib',
              column: 'c-cut',
              state: 'warn',
              ...link(PR, 'dev cutover is in review'),
            },
            { row: 'r-lib', column: 'c-pub', state: 'valid', ...link(`${PR}9`, 'published') },
            { row: 'r-app', column: 'c-cut', state: 'skip' },
            { row: 'r-app', column: 'c-pub', state: 'skip' },
          ],
        },
      ],
    }),
  )
  const server = startServer({ dir, port: 0, root: base })
  const port = await server.ready
  for (const theme of ['light', 'dark']) {
    const page = cspSafe(await browser.newPage())
    await page.setViewportSize({ width: 1100, height: 700 })
    await page.goto(`http://127.0.0.1:${port}/d/demo`)
    await page.waitForFunction(`document.querySelector('#persist').textContent !== '…'`)
    await page.evaluate(`document.querySelector('[data-theme-choice="${theme}"]').click()`)
    await page.evaluate(`document.querySelector('#left tr[data-node="r-lib"] th.rh').click()`)
    await page.screenshot({ path: join(SHOTS!, `matrix-links--${theme}--${TAG}.png`) })
    await page.close()
  }
  await browser.close()
  await server.close()
  rmSync(base, { recursive: true, force: true })
})
