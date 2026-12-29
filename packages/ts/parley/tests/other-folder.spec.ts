/**
 * An open page stays with the folder it is from. When `parley serve` for another folder takes its
 * port, with a document of the same id, the page says that it is offline, shows nothing of the
 * other folder and saves nothing there. It saves once its own server is back. In a real browser,
 * with two servers in turn on one port.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { type Browser, chromium, expect, type Page, test } from '@playwright/test'

import { type Server, startServer } from '../src/commands/serve.ts'
import type { Answers } from '../src/lib/doc.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import { cspSafe } from './csp-wait.ts'
import { showQuestions } from './panes.ts'

const NOTE = '[data-question-note="why"]'
const AT = '2026-10-16T00:00:00.000Z'

test.describe('two folders served in turn on one port', () => {
  let browser: Browser
  let base: string
  let server: Server | undefined
  let port = 0
  /** Every request the running server got, as method and path. */
  let requests: string[] = []
  const dir = (name: string) => join(base, name)
  const file = (name: string, id: string) => join(dir(name), `${id}.answers.json`)
  const note = (name: string, id: string) =>
    existsSync(file(name, id))
      ? (JSON.parse(readFileSync(file(name, id), 'utf8')) as Answers).choices.why?.note
      : undefined

  /** Stop the running server and start one on folder `name`, on the same port. */
  const serve = async (name: string) => {
    await server?.close()
    requests = []
    server = startServer({ dir: dir(name), port, root: base })
    server.server.on('request', (req) => requests.push(`${req.method} ${req.url}`))
    port = await server.ready
  }
  const open = async (id: string): Promise<Page> => {
    const page = cspSafe(await (await browser.newContext()).newPage())
    await page.goto(`http://127.0.0.1:${port}/d/${id}`)
    await showQuestions(page)
    await expect(page.locator('#persist')).toHaveText('saved to server')
    return page
  }

  test.beforeAll(async () => {
    base = mkdtempSync(join(tmpdir(), 'parley-other-folder-'))
    for (const name of ['x', 'y']) {
      mkdirSync(dir(name))
      for (const id of ['idle', 'typed', 'only-x'])
        if (name === 'x' || id !== 'only-x')
          writeFileSync(
            join(dir(name), `${id}.json`),
            JSON.stringify({
              id,
              title: `Folder ${name}`,
              created: '2026-10-16',
              blocks: [
                {
                  type: 'question',
                  id: 'asks',
                  questions: [{ id: 'why', kind: 'text', prompt: `Why ${name}?` }],
                },
              ],
            }),
          )
    }
    browser = await chromium.launch()
  })
  test.afterAll(async () => {
    await browser?.close()
    await server?.close()
    rmSync(base, { recursive: true, force: true })
  })

  for (const id of ['idle', 'only-x'])
    test(`an untouched page reads nothing from the other folder (${id})`, async () => {
      test.setTimeout(60_000)
      await serve('x')
      const page = await open(id)
      const theirs = {
        ...emptyAnswers(id),
        updated: AT,
        choices: { why: { selected: [], note: 'an answer in y', at: AT } },
      }
      writeFileSync(file('y', id), JSON.stringify(theirs))
      await serve('y')
      await expect.poll(() => requests.includes('GET /events'), { timeout: 15_000 }).toBe(true)
      await expect(page.locator('#away')).toBeVisible()
      await page.waitForTimeout(2500)
      await expect(page.locator('#away')).toBeVisible()
      expect(await page.title()).toContain('Folder x')
      expect(await page.inputValue(NOTE)).toBe('')
      await serve('x')
      await expect(page.locator('#away')).toBeHidden({ timeout: 15_000 })
      await page.context().close()
    })

  test('an answer typed while the other folder has the port is saved in its own folder', async () => {
    test.setTimeout(90_000)
    await serve('x')
    const page = await open('typed')
    await serve('y')
    await expect.poll(() => requests.includes('GET /events'), { timeout: 15_000 }).toBe(true)
    await page.fill(NOTE, 'for folder x')
    await expect(page.locator('#persist')).toHaveText('saved in this browser')
    await expect.poll(() => requests.includes('PUT /a/typed')).toBe(true)
    await expect(page.locator('#away')).toBeVisible()
    expect(note('y', 'typed')).toBeUndefined()
    await serve('x')
    await expect.poll(() => note('x', 'typed'), { timeout: 40_000 }).toBe('for folder x')
    await expect(page.locator('#persist')).toHaveText('saved to server')
    await expect(page.locator('#away')).toBeHidden()
    expect(note('y', 'typed')).toBeUndefined()
    await page.context().close()
  })
})
