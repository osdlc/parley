/**
 * A table row is one item for the reader: a click on any of its cells, or Enter on the row, selects
 * the row, in the grid and in the `fields` layout. The outline covers the row, and the dock names it
 * with Comment. A cell keeps its own id: a comment on it, or on words in it, shows with its row, and
 * Show in page goes to it. A chart's mark and a matrix's column have a place in the dock too.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium, expect, test, type Browser, type Page } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import { emptyAnswers, type Answers } from '../src/lib/doc.ts'
import { cspSafe } from './csp-wait.ts'
import { BARS, dragOver, openThread } from './panes.ts'

const SENT = '2026-10-23T00:00:00.000Z'
const columns = [
  { id: 'word', title: 'Word' },
  { id: 'meaning', title: 'Meaning' },
  { id: 'uses', title: 'Uses', kind: 'number' },
]
const DOC = {
  id: 'rows',
  title: 'Rows',
  created: '2026-10-23',
  blocks: [
    {
      type: 'table',
      id: 'words',
      title: 'Words',
      columns,
      rows: [
        { id: 'alpha', cells: { word: 'Alpha', meaning: 'The first letter', uses: 3 } },
        { id: 'beta', cells: { word: 'Beta', meaning: 'The second', uses: 4 }, detail: 'More.' },
      ],
    },
    {
      type: 'table',
      id: 'record',
      title: 'Record',
      layout: 'fields',
      columns,
      rows: [{ id: 'gamma', cells: { word: 'Gamma', meaning: 'The third', uses: 5 } }],
    },
    {
      type: 'chart',
      id: 'chart',
      title: 'Chart',
      kind: 'bar',
      x: 'word',
      y: ['uses'],
      columns: [columns[0], columns[2]],
      rows: [
        { id: 'one', cells: { word: 'One', uses: 3 } },
        { id: 'two', cells: { word: 'Two', uses: 4 } },
      ],
    },
  ],
}
const answers = () => ({
  ...emptyAnswers('rows'),
  settings: { intro: SENT },
  comments: [{ id: 'c1', node: 'beta.meaning', text: 'Second of what?', at: SENT, sent: SENT }],
})

let browser: Browser | undefined
let server: Server | undefined
let base = ''
let port = 0
const file = () => join(base, 'rows.answers.json')
const onDisk = () => JSON.parse(readFileSync(file(), 'utf8')) as Answers
test.beforeAll(async () => {
  browser = await chromium.launch()
  base = mkdtempSync(join(tmpdir(), 'parley-rows-'))
  writeFileSync(join(base, 'rows.json'), JSON.stringify(DOC))
  writeFileSync(
    join(base, 'rows-canvas.json'),
    JSON.stringify({ ...DOC, id: 'rows-canvas', layout: 'canvas' }),
  )
  server = startServer({ dir: base, port: 0, root: base })
  port = await server.ready
})
test.afterAll(async () => {
  await browser?.close()
  await server?.close()
  if (base) rmSync(base, { recursive: true, force: true })
})

/** The page with the conversation pinned beside the reading, and a clean answers file. */
async function open(doc = 'rows'): Promise<Page> {
  writeFileSync(file(), JSON.stringify(answers()))
  const page = cspSafe(await browser!.newPage({ viewport: { width: 1440, height: 900 } }))
  await page.addInitScript(BARS)
  await page.goto(`http://127.0.0.1:${port}/d/${doc}`)
  await page.waitForFunction(`document.querySelector('#persist').textContent === 'saved to server'`)
  return page
}
/** The items outlined in the reading, and what the dock names. */
const picked = async (page: Page) => ({
  on: await page.evaluate<string[]>(
    `Array.from(document.querySelectorAll('#left [data-node].on'), (e) => e.dataset.node)`,
  ),
  dock: (await page.locator('#here').isVisible()) ? await page.innerText('#here-name') : '',
})

for (const [name, cell, row, title] of [
  ['the name', 'tr[data-node="alpha"] th', 'alpha', 'Alpha'],
  ['a middle cell', '[data-node="alpha.meaning"]', 'alpha', 'Alpha'],
  ['the last cell', '[data-node="beta.uses"]', 'beta', 'Beta'],
  ['the first field', '[data-node="gamma.word"]', 'gamma', 'Gamma'],
  ['a later field', '[data-node="gamma.meaning"]', 'gamma', 'Gamma'],
] as const)
  test(`a click on ${name} selects the row`, async () => {
    const page = await open()
    await page.click(`#left ${cell}`)
    expect(await picked(page)).toEqual({ on: [row], dock: title })
    await page.click('#comment-here')
    await expect(page.locator('#composer-on')).toHaveText(title)
    await page.keyboard.type('On the row')
    await page.click('#composer button[value="send"]')
    await expect.poll(() => onDisk().comments.map((c) => c.node)).toContain(row)
    await page.close()
  })

test('from the keyboard a row is one stop, and Enter selects it', async () => {
  const page = await open()
  await page.focus('#left tr[data-node="alpha"]')
  await page.keyboard.press('Enter')
  expect(await picked(page)).toEqual({ on: ['alpha'], dock: 'Alpha' })
  await page.keyboard.press('Tab')
  expect(await page.evaluate<string>(`document.activeElement.dataset.node`)).toBe('beta')
  await page.keyboard.press(' ')
  expect(await picked(page)).toEqual({ on: ['beta'], dock: 'Beta' })
  await page.keyboard.press('k')
  expect(await picked(page)).toEqual({ on: ['alpha'], dock: 'Alpha' })
  await page.close()
})

test('a comment on a cell shows with its row, and Show in page goes to it', async () => {
  const page = await open()
  await openThread(page, 'c1')
  await expect(page.locator('.thread-on .msg .text')).toHaveText('Second of what?')
  await page.click('.thread-head [data-show]')
  await expect(page.locator('#left [data-node="beta.meaning"]')).toHaveClass(/goto-flash/)
  await page.close()
})

test('Show in page on a row brings it back into view', async () => {
  const page = await open()
  await page.click('#left [data-node="alpha.uses"]')
  await page.evaluate(`document.querySelector('#left').scrollTop = 1e6`)
  await page.click('#show-here')
  await expect(page.locator('#left tr[data-node="alpha"]')).toBeInViewport()
  expect(await picked(page)).toEqual({ on: ['alpha'], dock: 'Alpha' })
  await page.close()
})

test('words selected in a cell make a comment on the cell', async () => {
  const page = await open()
  await dragOver(page, '#left [data-node="alpha.meaning"]')
  await page.keyboard.press('c')
  await page.keyboard.type('Which alphabet?')
  await page.click('#composer button[value="send"]')
  await expect.poll(() => onDisk().comments.map((c) => c.node)).toContain('alpha.meaning')
  await expect(page.locator('#right .thread', { hasText: 'Which alphabet?' })).toBeVisible()
  await page.close()
})

test('a mark in a chart has a place in the dock', async () => {
  const page = await open()
  await page.locator('#left [data-node="chart.two.uses"]').first().click()
  const { on, dock } = await picked(page)
  expect(on).toContain('chart.two.uses')
  expect(dock).toContain('Two')
  await page.close()
})

test('on a card of the canvas a click on a cell selects the row too', async () => {
  const page = await open('rows-canvas')
  expect(await page.evaluate<boolean>(`document.body.classList.contains('canvas')`)).toBe(true)
  await page.click('#left [data-node="alpha.meaning"]')
  expect(await picked(page)).toEqual({ on: ['alpha'], dock: 'Alpha' })
  await page.click('#left [data-node="gamma.uses"]')
  expect(await picked(page)).toEqual({ on: ['gamma'], dock: 'Gamma' })
  await page.close()
})
