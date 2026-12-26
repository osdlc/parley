/**
 * Which model and harness the agent is: over the title, in the status and in Settings for the
 * document's author, and on each of the agent's messages, with a note on one from another agent.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { type Browser, chromium, expect, type Page, test } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import { cspSafe } from './csp-wait.ts'
import { openThread } from './panes.ts'

const DOC = 'signed'
const HOSTILE = '<img src=x onerror=alert(1)>'
const AT = '2026-10-20T10:00:00.000Z'

const doc = (author?: object, text = 'Reads are slow.') => ({
  id: DOC,
  title: 'Orders change',
  created: '2026-10-21',
  ...(author ? { author } : {}),
  blocks: [{ id: 'why', type: 'prose', title: 'Why', text }],
})
const reply = (id: string, by?: object, who?: object) => ({
  id,
  from: 'agent',
  text: `Reply ${id}.`,
  at: AT,
  ...(by ? { by } : {}),
  ...(who ? { who } : {}),
})

let browser: Browser
let server: Server
let dir: string
let port: number

test.beforeAll(async () => {
  browser = await chromium.launch()
})
test.afterAll(async () => {
  await browser.close()
})
test.beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'parley-signed-'))
  server = startServer({ dir, port: 0 })
  port = await server.ready
})
test.afterEach(async () => {
  await server.close()
  rmSync(dir, { recursive: true, force: true })
})

async function open(author: object | undefined, replies: object[], width = 1280): Promise<Page> {
  writeFileSync(join(dir, `${DOC}.json`), JSON.stringify(doc(author)))
  writeFileSync(
    join(dir, `${DOC}.answers.json`),
    JSON.stringify({
      doc: DOC,
      updated: AT,
      verdict: 'reviewing',
      choices: {},
      comments: [{ id: 'c1', node: 'why', text: 'Why?', at: AT, sent: AT, replies }],
    }),
  )
  const page = cspSafe(await browser.newPage({ viewport: { width, height: 844 } }))
  await page.goto(`http://127.0.0.1:${port}/d/${DOC}`)
  await page.waitForFunction(
    `document.querySelector('#persist')?.textContent === 'saved to server'`,
  )
  return page
}
/** Each agent message as its signature and whether it says it is not from the author. */
const signatures = (page: Page) =>
  page.$$eval('#right .msg.agent', (els) =>
    els.map((e) => [e.querySelector('.who')!.textContent, !!e.querySelector('.not-author')]),
  )

test('a message is signed by the model and harness that wrote it, with a note when that is not the author', async () => {
  const page = await open({ model: 'sample-1', harness: 'codex' }, [
    reply('r1', { model: 'sample-1', harness: 'codex' }),
    reply('r2', { model: 'sample-2', harness: 'codex' }),
    reply('r3', { model: 'sample-1', harness: 'cursor' }),
    reply('r4'),
    // It gives less than the document does, which does not make it another agent.
    reply('r5', { harness: 'codex' }),
    reply('r6', { model: 'sample-1' }, { id: 'u-aaaaaa', name: 'Kim', agent: true }),
    reply('r7', { model: HOSTILE }),
  ])
  await openThread(page, 'c1')
  expect(await signatures(page)).toEqual([
    ['sample-1 · Codex', false],
    ['sample-2 · Codex', true],
    ['sample-1 · Cursor', true],
    ['Agent', false],
    ['Codex', false],
    ["Kim's agent · sample-1", false],
    [HOSTILE, true],
  ])
  expect(await page.locator('#right .msg img').count()).toBe(0)
  await expect(page.locator('#right .not-author').first()).toHaveAttribute(
    'title',
    'The document was written by sample-1 · Codex',
  )
  await page.close()
})

test('another spelling of the same model or harness is the same agent', async () => {
  // The library's id for a harness, and a name that reads as the model's id.
  const page = await open({ model: 'Sample Model 1.5', harness: 'claude' }, [
    reply('r1', { model: 'sample-model-1-5', harness: 'claude-code' }),
    reply('r2', { model: 'sample-model-1.5', harness: 'Claude Code' }),
    reply('r3', { model: 'sample-model-1', harness: 'claude-code' }),
    reply('r4', { model: 'sample-model-1-5', harness: 'codex' }),
  ])
  await expect(page.locator('.byline')).toContainText('By Sample Model 1.5 · Claude Code')
  await openThread(page, 'c1')
  expect(await signatures(page)).toEqual([
    ['sample-model-1-5 · Claude Code', false],
    ['sample-model-1.5 · Claude Code', false],
    ['sample-model-1 · Claude Code', true],
    ['sample-model-1-5 · Codex', true],
  ])
  await page.close()
})

test('the author is over the title, in the status and in Settings, and follows a rewrite', async () => {
  const page = await open({ model: 'sample-1', harness: 'codex' }, [])
  await expect(page.locator('.byline')).toContainText('By sample-1 · Codex')
  await page.click('#island-bar')
  await expect(page.locator('#written')).toHaveText('Written by sample-1 · Codex')
  await expect(page.locator('#written')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.evaluate(`window.kept = true`)
  writeFileSync(
    join(dir, `${DOC}.json`),
    JSON.stringify(doc({ model: HOSTILE, harness: 'pi' }, 'Reads are still slow.')),
  )
  await expect(page.locator('#written')).toHaveText(`Written by ${HOSTILE} · pi`)
  await expect(page.locator('#about-written')).toHaveText(`${HOSTILE} · pi`)
  await expect(page.locator('.byline')).toContainText(`By ${HOSTILE} · pi`)
  // Swapped in, not reloaded.
  expect(await page.evaluate(`window.kept`)).toBe(true)
  await page.close()
})

test('a document that does not name its author says nothing, and no message is marked', async () => {
  const page = await open(undefined, [reply('r1', { model: 'sample-1', harness: 'codex' })])
  await openThread(page, 'c1')
  expect(await signatures(page)).toEqual([['sample-1 · Codex', false]])
  await expect(page.locator('#written')).toBeHidden()
  expect(await page.locator('#about-written').textContent()).toBe('The document does not say')
  await page.close()
})

test('at 390 px a long model name wraps inside its message', async () => {
  const long = 'a-model-with-a-long-name-'.repeat(4)
  const page = await open(
    { model: 'sample-1' },
    [reply('r1', { model: long, harness: 'codex' })],
    390,
  )
  await page.click('#talk')
  await openThread(page, 'c1')
  const [msg, inner] = await page.$eval('#right .msg.agent', (m) => [
    m.getBoundingClientRect().right,
    Math.max(...[...m.querySelectorAll('.meta > *')].map((e) => e.getBoundingClientRect().right)),
  ])
  expect(inner).toBeLessThanOrEqual(msg! + 0.5)
  await page.close()
})
