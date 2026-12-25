/**
 * Downloads from a served page, from Settings and from the command palette: the files are named
 * <id>.html and <id>.md, and the saved copy opens as a static page with the answers it had.
 */
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium, expect, test } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import { cspSafe } from './csp-wait.ts'
import { pressIn } from './panes.ts'

const ID = 'orders-design-review'
const SRC = join(import.meta.dirname, '..', 'examples', 'sql', `${ID}.json`)
const READY = `document.querySelector('#persist').textContent !== '…'`
const WAIT = { timeout: 45_000 }
const SAID = 'Is 0.4% measured on production or on the replica?'
const AT = '2026-10-20T10:00:00.000Z'

test('Settings and the palette download a copy that shows the answers', async () => {
  test.setTimeout(120_000)
  const base = mkdtempSync(join(tmpdir(), 'parley-dl-'))
  const dir = join(base, 'docs')
  mkdirSync(dir)
  copyFileSync(SRC, join(dir, `${ID}.json`))
  writeFileSync(
    join(dir, `${ID}.answers.json`),
    JSON.stringify({
      ...emptyAnswers(ID),
      comments: [{ id: 'c1', node: 'intro', text: SAID, at: AT, sent: AT }],
      choices: { 'q-enum-vs-table': { selected: ['table'], at: AT } },
    }),
  )
  const server: Server = startServer({ dir, port: 0, root: base })
  const port = await server.ready
  const browser = await chromium.launch()
  try {
    const context = await browser.newContext({ acceptDownloads: true })
    const page = cspSafe(await context.newPage())
    await page.goto(`http://127.0.0.1:${port}/d/${ID}`)
    await page.waitForFunction(READY, undefined, WAIT)
    const saved: string[] = []
    const keep = async (dl: { suggestedFilename(): string; saveAs(p: string): Promise<void> }) => {
      saved.push(dl.suggestedFilename())
      await dl.saveAs(join(base, dl.suggestedFilename()))
    }

    // Settings: two links beside Export, reached by keyboard.
    await pressIn(page, '#settings-btn')
    for (const link of ['#dl-html', '#dl-md']) {
      const [dl] = await Promise.all([
        page.waitForEvent('download'),
        page.focus(link).then(() => page.keyboard.press('Enter')),
      ])
      await keep(dl)
    }
    await page.keyboard.press('Escape')

    // The palette lists both and runs them with Settings closed.
    for (const label of ['Download a copy of the page (.html)', 'Download the markdown (.md)']) {
      await page.keyboard.press('ControlOrMeta+k')
      await page.fill('#palette-input', label)
      const [dl] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Enter')])
      await keep(dl)
    }
    expect(saved).toEqual([`${ID}.html`, `${ID}.md`, `${ID}.html`, `${ID}.md`])
    expect(readFileSync(join(base, `${ID}.md`), 'utf8')).toContain('parley:item')

    // The copy opens as a static page, with no download row, and shows the thread and the choice.
    const file = cspSafe(await context.newPage())
    await file.goto(`file://${join(base, `${ID}.html`)}`)
    await file.waitForFunction(READY, undefined, WAIT)
    expect(await file.evaluate<boolean>(`document.body.classList.contains('static')`)).toBe(true)
    await pressIn(file, '#settings-btn')
    expect(
      await file.evaluate<boolean>(
        `document.querySelector('#copy-row').getClientRects().length === 0`,
      ),
    ).toBe(true)
    expect(await file.evaluate<string>(`document.querySelector('#right').textContent`)).toContain(
      SAID,
    )
    expect(
      await file.evaluate<boolean>(
        `document.querySelector('input[data-question="q-enum-vs-table"][value="table"]').checked`,
      ),
    ).toBe(true)
  } finally {
    await browser.close()
    await server.close()
    rmSync(base, { recursive: true, force: true })
  }
})
