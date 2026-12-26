/**
 * The conversation as one dock: the Threads list of short rows, a thread open in the same panel,
 * its reply box, Back, what each Esc does, what a closed row keeps unseen, and the one form that
 * starts a thread on an item or on selected words. In Islands and Bars, and at a phone's width.
 */
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { spawnRunner } from '@osdlc/command-seam'
import { type Browser, chromium, expect, type Page, test } from '@playwright/test'

import { startServer, type Server } from '../src/commands/serve.ts'
import { type Answers, type Comment, emptyAnswers } from '../src/lib/doc.ts'
import { cspSafe } from './csp-wait.ts'
import { BARS, openThread, replyIn, SETTLED, showConversation, showTab } from './panes.ts'

const DOC = 'orders-design-review'
const AT = '2026-10-20T10:00:00.000Z'
const LATER = '2026-10-20T10:04:00.000Z'
const WAIT = { timeout: 30_000 }
const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')
const STYLES = [
  ['Islands', ''],
  ['Bars', BARS],
] as const

const agent = (id: string, text: string) => ({ id, from: 'agent' as const, text, at: LATER })
const mine = (id: string, text: string) => ({
  id,
  from: 'reviewer' as const,
  text,
  at: LATER,
  sent: LATER,
})
const thread = (id: string, node: string, text: string, more: Partial<Comment> = {}): Comment => ({
  id,
  node,
  text,
  at: AT,
  sent: AT,
  ...more,
})
const LINE = 'The backfill runs in batches and pauses while the replica lags behind it. '
/** Threads on eight items, enough to scroll the list. c1 has a new reply; long ends with one. */
const THREADS: Comment[] = [
  thread('c1', 'customers', 'Is this measured on production?', {
    replies: [agent('r1', 'On the replica.')],
  }),
  thread('c2', 'orders', 'How long does it hold its lock?'),
  thread('long', 'op-type', 'A long one.', {
    replies: [
      ...Array.from({ length: 12 }, (_, i) =>
        i % 2 ? agent(`l${i}`, LINE.repeat(3)) : mine(`l${i}`, LINE.repeat(2)),
      ),
      mine('l12', 'And then?'),
      agent('l13', LINE.repeat(3)),
    ],
  }),
  ...['order_items', 'products', 'op-add', 'op-backfill', 'op-notnull', 'op-drop', 'w-load'].map(
    (node, i) => thread(`more${i}`, node, `${LINE.repeat(2)}Thread ${i}.`),
  ),
  { id: 'draft', node: 'w-cancel', text: 'A private note', at: AT },
]

/** A document with a link to a file, and a table whose column a rewrite can drop. */
const column = (name: string, purpose: string) => ({
  id: `jobs.${name}`,
  name,
  type: 'text',
  purpose,
})
const drafts = (columns: ReturnType<typeof column>[]) => ({
  id: 'drafts',
  title: 'Drafts',
  blocks: [
    { id: 'intro', type: 'prose', text: 'Read [the notes](docs/notes.md) before the plan.' },
    {
      id: 'schema',
      type: 'schema',
      title: 'Tables',
      tables: [{ id: 'jobs', name: 'jobs', purpose: 'One row per job.', columns }],
    },
  ],
})
const STATE = column('state', 'Where the job stands right now.')
const DRAFTS = drafts([STATE, column('owner', 'Who runs it.')])

let browser: Browser
let base: string
let dir: string
let server: Server
let port = 0
const file = () => join(dir, `${DOC}.answers.json`)
const saved = () => JSON.parse(readFileSync(file(), 'utf8')) as Answers
const write = (comments: Comment[], more: Partial<Answers> = {}) =>
  writeFileSync(
    file(),
    JSON.stringify({ ...emptyAnswers(DOC), settings: { intro: AT }, comments, ...more }),
  )

test.beforeAll(async () => {
  browser = await chromium.launch()
  base = mkdtempSync(join(tmpdir(), 'parley-thread-view-'))
  dir = join(base, 'docs')
  mkdirSync(dir)
  copyFileSync(
    join(import.meta.dirname, '..', 'examples', 'sql', `${DOC}.json`),
    join(dir, `${DOC}.json`),
  )
  writeFileSync(join(dir, 'notes.md'), '# Notes\n\nThe freeze starts on Monday.\n')
  // The viewer serves files of a repository only.
  spawnRunner('git').run(['init', '-q'], { cwd: base, env: { GIT_CONFIG_GLOBAL: '/dev/null' } })
  server = startServer({ dir, port: 0, root: base })
  port = await server.ready
})
test.afterAll(async () => {
  await server?.close()
  await browser?.close()
  rmSync(base, { recursive: true, force: true })
})
test.describe.configure({ timeout: 45_000 })

interface Options {
  init?: string
  width?: number
  touch?: boolean
  comments?: Comment[]
  answers?: Partial<Answers>
}
async function open(opts: Options = {}): Promise<Page> {
  write(opts.comments ?? THREADS, opts.answers)
  const context = await browser.newContext({
    viewport: { width: opts.width ?? 1280, height: 900 },
    ...(opts.touch ? { hasTouch: true, isMobile: true } : {}),
  })
  const page = cspSafe(await context.newPage()) as Page
  if (opts.init) await page.addInitScript(opts.init)
  await page.goto(`http://127.0.0.1:${port}/d/${DOC}`)
  await page.waitForFunction(
    `document.querySelector('#persist').textContent === 'saved to server' && document.querySelector('#right .thread')`,
    undefined,
    WAIT,
  )
  return page
}
const shown = (page: Page, sel: string) => page.locator(sel).first().isVisible()
const top = (page: Page) => page.evaluate<number>(`document.querySelector('#right').scrollTop`)
const opened = (page: Page) =>
  page.evaluate<string>(`document.querySelector('#right').dataset.thread || ''`)
/** The focused control: a row's thread, an id, or a field's thread; '' when it is hidden or nothing. */
const focus = (page: Page) =>
  page.evaluate<string>(`(() => {
    const a = document.activeElement;
    if (!a || a === document.body || !a.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return '';
    const f = a.closest('.reply-form');
    return a.dataset.openThread ? 'row ' + a.dataset.openThread : f ? 'reply ' + f.dataset.replyComment : a.id || a.dataset.node || a.tagName;
  })()`)
const box = (id: string) => `[data-reply-comment="${id}"] textarea`
const unread = (page: Page) =>
  page.evaluate<string>(`document.querySelector('#unread').textContent`)

/** Select these words of the reading as a drag does, from one point in the text to another. */
const select = (page: Page, words: string) =>
  page.evaluate(`(() => {
    const w = document.createTreeWalker(document.querySelector('#left'), NodeFilter.SHOW_TEXT);
    for (let n; (n = w.nextNode()); ) {
      const i = n.data.indexOf(${JSON.stringify(words)}); if (i < 0) continue;
      getSelection().setBaseAndExtent(n, i, n, i + ${words.length}); return;
    }
  })()`)

test.describe('the list', () => {
  for (const [style, init] of STYLES)
    test(`shows a short row for each thread: ${style}`, async () => {
      const page = await open({ init })
      await showTab(page, 'threads')
      const rows = await page.locator('#right .thread-open').allInnerTexts()
      expect(rows).toHaveLength(THREADS.length)
      const says = (id: string) =>
        page.locator(`#right [data-open-thread="${id}"]`).evaluate((b) => b.textContent)
      expect(await says('c1')).toBe(
        'New reply · 2 messages · Open the thread: Is this measured on production?',
      )
      expect(rows[0]).toMatch(/^New reply · 2 messages · Open/)
      expect(await says('c2')).toContain('Waiting for a reply · 1 message · Open')
      expect(await says('draft')).toContain('Draft · Open')
      // No other row says it has a new reply, and no row shows a reply, a time or a reply box.
      expect(await page.locator('#right .row-new').filter({ visible: true }).count()).toBe(2)
      for (const part of ['.msg:not(.root)', '.meta', '.avatar', '.reply-form', '.delete', '.foot'])
        expect(await page.locator(`#right ${part}`).filter({ visible: true }).count(), part).toBe(0)
      // Two lines of the comment at most.
      const tall = await page.evaluate<number>(
        `Math.max(...[...document.querySelectorAll('#right .thread')].map((t) => t.getBoundingClientRect().height))`,
      )
      expect(tall).toBeLessThan(80)
      await page.context().close()
    })

  test('a reply in a closed row stays new; open for a second, it is seen', async () => {
    const page = await open({ comments: THREADS.slice(0, 2) })
    await showTab(page, 'threads')
    expect(await shown(page, '#right [data-open-thread="c1"]')).toBe(true)
    await sleep(1800)
    expect(await unread(page)).toBe('1 new reply')
    await openThread(page, 'c1')
    await page.waitForFunction(`document.querySelector('#unread').hidden`, undefined, WAIT)
    await page.click('#thread-back')
    expect(await page.locator('#right .row-new').filter({ visible: true }).count()).toBe(0)
    await page.context().close()
  })

  test('a filter picks rows, and never hides the open thread', async () => {
    const page = await open()
    await showTab(page, 'threads')
    await page.click('[data-filter="new"]')
    expect(await page.locator('#right .thread').filter({ visible: true }).count()).toBe(2)
    await page.click('#right [data-open-thread="c1"]')
    await page.waitForFunction(
      `!document.querySelector('.msg[data-msg="r1"]').classList.contains('unread')`,
      undefined,
      WAIT,
    )
    expect(await shown(page, '.msg[data-msg="r1"]')).toBe(true)
    // Its row has left the filtered list, so the focus goes to the tab.
    await page.click('#thread-back')
    expect(await shown(page, '#right [data-open-thread="c1"]')).toBe(false)
    expect(await focus(page)).toBe('tab-threads')
    await page.context().close()
  })
})

test.describe('an open thread', () => {
  for (const [style, init, width] of [
    ['Islands', '', 1280],
    ['Bars', BARS, 1280],
    ['Islands', '', 390],
    ['Bars', BARS, 390],
  ] as const)
    test(`replaces the list, and Back returns to the same place: ${style}, ${width} px`, async () => {
      const page = await open({ init, width })
      if (!(await shown(page, '#conv'))) await page.click('#talk')
      await page.waitForFunction(SETTLED)
      await page.evaluate(`document.querySelector('#right').scrollTop = 130`)
      // The click brings its row into view, so the row is there before the place is read: how far
      // down the list it is depends on the font.
      const row = page.locator('#right [data-open-thread="more4"]')
      await row.scrollIntoViewIfNeeded()
      const at = await top(page)
      expect(at).toBeGreaterThan(100)
      await row.click()
      expect(await opened(page)).toBe('more4')
      expect(await page.locator('#right .thread').filter({ visible: true }).count()).toBe(1)
      for (const gone of ['#filters', '#here', '#right .node-title'])
        expect(await shown(page, gone), gone).toBe(false)
      // The tabs stay above it.
      for (const kept of [
        '#tab-threads',
        '#tab-questions',
        '#tab-doc',
        '#thread-back',
        box('more4'),
      ])
        expect(await shown(page, kept), kept).toBe(true)
      // Opened to be read: Back has the focus, and the reply box is one press away.
      expect(await focus(page)).toBe('thread-back')
      await page.click('#thread-back')
      expect(await opened(page)).toBe('')
      expect(await top(page)).toBe(at)
      expect(await focus(page)).toBe('row more4')
      await page.context().close()
    })

  test('keeps its labelled reply box in view, and opens at the first new reply', async () => {
    const page = await open()
    await openThread(page, 'long')
    const place = () =>
      page.evaluate<{ form: boolean; reply: number }>(`(() => {
        const r = document.querySelector('#right').getBoundingClientRect(), f = document.querySelector('.thread-on .reply-form').getBoundingClientRect();
        return { form: f.top >= r.top && f.bottom <= r.bottom + 1, reply: document.querySelector('.msg[data-msg="l13"]').getBoundingClientRect().top - r.top };
      })()`)
    const at = await place()
    expect(at.form).toBe(true)
    expect(at.reply).toBeGreaterThanOrEqual(0)
    expect(at.reply).toBeLessThan(700)
    await page.evaluate(`document.querySelector('#right').scrollTop = 0`)
    expect((await place()).form).toBe(true)
    expect(await page.locator('.thread-on .reply-label').innerText()).toBe('Reply in this thread')
    expect(await page.locator(box('long')).getAttribute('aria-label')).toBe('Reply in this thread')
    await page.context().close()
  })

  test('a reply typed and not sent survives j, k, Back and another thread', async () => {
    const page = await open()
    await replyIn(page, 'c1')
    await page.keyboard.type('Half a thought')
    await page.focus('#left [data-node="orders"]')
    for (const key of ['j', 'k']) {
      await page.keyboard.press(key)
      // Another item is picked: the list, with it first.
      expect(await opened(page)).toBe('')
      expect(await shown(page, '#here')).toBe(true)
      await openThread(page, 'c1')
      expect(await page.inputValue(box('c1'))).toBe('Half a thought')
      await page.focus('#left [data-node="orders"]')
    }
    await replyIn(page, 'c2')
    await page.keyboard.type('Sent from here')
    await page.keyboard.press('Enter')
    await expect.poll(() => saved().comments[1]!.replies?.length, WAIT).toBe(1)
    expect(await opened(page)).toBe('c2')
    await openThread(page, 'c1')
    expect(await page.inputValue(box('c1'))).toBe('Half a thought')
    await page.context().close()
  })

  for (const [style, init] of STYLES)
    test(`Esc takes one step at a time, each with the focus on a control in view: ${style}`, async () => {
      const page = await open({ init, width: 1050 })
      // Opened by a press, so the last step gives the focus to the button.
      await page.click('#talk')
      await page.click('#left [data-node="op-type"]')
      const fold = () =>
        page.evaluate<boolean>(`!!document.querySelector('#left .more[data-more="op-type"][open]')`)
      const on = () =>
        page.evaluate<number>(`document.querySelectorAll('#left [data-node].on').length`)
      expect(await fold()).toBe(true)
      await openThread(page, 'long')
      await page.keyboard.press('Escape')
      expect([await opened(page), await fold()]).toEqual(['', true])
      expect(await focus(page)).toBe('row long')
      await page.keyboard.press('Escape')
      expect([await fold(), (await on()) > 0]).toEqual([false, true])
      expect(await focus(page)).toBe('row long')
      await page.keyboard.press('Escape')
      expect([await on(), await shown(page, '#conv')]).toEqual([0, true])
      expect(await focus(page)).toBe('row long')
      await page.keyboard.press('Escape')
      // Pinned, it stays open.
      expect(await shown(page, '#conv')).toBe(true)
      expect(await focus(page)).toBe('talk')
      await page.context().close()
    })

  test('Threads pressed again goes back to the list; another tab and back keeps the thread', async () => {
    const page = await open()
    await openThread(page, 'c2')
    await page.click('#tab-questions')
    await page.click('#tab-threads')
    expect(await opened(page)).toBe('c2')
    await page.click('#tab-threads')
    expect(await opened(page)).toBe('')
    await page.context().close()
  })

  test('Show in page scrolls the reading to the place', async () => {
    const page = await open()
    await openThread(page, 'more6')
    await page.click('#thread-show')
    await page.waitForFunction(
      `(() => { const r = document.querySelector('#left [data-node="w-load"]').getBoundingClientRect(); return r.top > 0 && r.bottom < innerHeight; })()`,
      undefined,
      WAIT,
    )
    expect(await opened(page)).toBe('more6')
    await page.context().close()
  })

  test('deleted, it gives way to the list', async () => {
    const page = await open()
    await openThread(page, 'c2')
    await page.click('.thread-on .delete')
    expect(await opened(page)).toBe('')
    expect(await page.locator('#right .thread').filter({ visible: true }).count()).toBe(
      THREADS.length - 1,
    )
    expect(await focus(page)).toBe('tab-threads')
    await page.context().close()
  })

  test('a finger that opens one does not bring up the keyboard', async () => {
    const page = await open({ width: 390, touch: true })
    await page.tap('#talk')
    await page.waitForFunction(SETTLED)
    await page.tap('#right [data-open-thread="c2"]')
    expect(await opened(page)).toBe('c2')
    expect(await focus(page)).toBe('thread-back')
    await page.context().close()
  })
})

test.describe('the ways into a thread', () => {
  const quote = { type: 'TextQuoteSelector' as const, exact: 'one typed column' }
  const QUOTED = [
    thread('q1', 'intro', 'First on these words', { selector: quote }),
    thread('q2', 'intro', 'Second on these words', { selector: quote }),
    ...THREADS,
  ]
  const words = (page: Page) =>
    page.evaluate<{ x: number; y: number }>(
      `(() => { const r = [...CSS.highlights.get('parley-anno'), ...CSS.highlights.get('parley-anno-hot')].find((x) => x.toString() === 'one typed column').getClientRects()[0]; return { x: r.left + 6, y: r.top + r.height / 2 }; })()`,
    )

  for (const [style, init] of STYLES)
    test(`a pin, a mark on the line and u each open one: ${style}`, async () => {
      const page = await open({ init, comments: THREADS.slice(0, 3) })
      const pin = page.locator('.pins .pin.t.new').first()
      await pin.click()
      expect(await opened(page)).toBe('c1')
      await page.waitForFunction(SETTLED)
      const mark = page.locator('#line .line-mark[aria-label*="How long does it hold"]')
      await mark.click()
      expect(await opened(page)).toBe('c2')
      await page.click('#thread-back')
      await page.evaluate(`document.activeElement.blur()`)
      await page.keyboard.press('u')
      expect(['c1', 'long']).toContain(await opened(page))
      expect(
        await page.evaluate<string>(`document.activeElement.closest('.msg').dataset.msg`),
      ).toMatch(/^(r1|l13)$/)
      await page.context().close()
    })

  test('a click on quoted words opens their thread, and the next one on the same words', async () => {
    const page = await open({ comments: QUOTED })
    const press = async () => {
      await page.waitForFunction(SETTLED)
      const at = await words(page)
      await page.mouse.move(at.x, at.y)
      await page.waitForFunction(`document.body.classList.contains('over-quote')`)
      await page.mouse.click(at.x, at.y)
    }
    await press()
    expect(await opened(page)).toBe('q1')
    await press()
    expect(await opened(page)).toBe('q2')
    await press()
    expect(await opened(page)).toBe('q1')
    // Nothing previews the thread over the words.
    expect(
      await page.locator('body > :not(:has(#conv)) .msg').filter({ visible: true }).count(),
    ).toBe(0)
    await page.context().close()
  })

  test('a page that comes back opens on the thread, and Back on the place in the list', async () => {
    const kept = { right: 0, top: 0, open: true, tab: 'threads', thread: 'more5', list: 90 }
    const page = await open({
      init: `if (!sessionStorage.getItem('once')) { sessionStorage.setItem('once', '1'); sessionStorage.setItem('parley:scroll:${DOC}', '${JSON.stringify(kept)}') }`,
    })
    await expect(page.locator('.thread-on')).toBeVisible()
    expect(await opened(page)).toBe('more5')
    await page.click('#thread-back')
    expect(await top(page)).toBe(90)
    await page.context().close()
  })
})

test.describe('while a thread is open', () => {
  test('a reply that arrives shows in it, with the typed words and the focus kept', async () => {
    const page = await open()
    await replyIn(page, 'c2')
    await page.keyboard.type('Typing')
    const now = saved()
    now.comments[1]!.replies = [agent('new', 'Under a second.')]
    writeFileSync(file(), JSON.stringify(now))
    await expect(page.locator('.thread-on .msg[data-msg="new"]')).toBeVisible(WAIT)
    expect(await opened(page)).toBe('c2')
    expect(await focus(page)).toBe('reply c2')
    expect(await page.inputValue(box('c2'))).toBe('Typing')
    // One that arrives below what is being read does not move it.
    await openThread(page, 'long')
    await page.evaluate(`document.querySelector('#right').scrollTop = 60`)
    const more = saved()
    more.comments[2]!.replies!.push(agent('below', LINE.repeat(4)))
    writeFileSync(file(), JSON.stringify(more))
    await page.waitForFunction(`document.querySelector('.msg[data-msg="below"]')`, undefined, WAIT)
    expect(await top(page)).toBe(60)
    await page.context().close()
  })

  test('a rewrite of the document keeps it open, and a focused row keeps the focus', async () => {
    const page = await open()
    const path = join(dir, `${DOC}.json`)
    const before = readFileSync(path, 'utf8')
    const rewrite = async (title: string) => {
      writeFileSync(path, JSON.stringify({ ...JSON.parse(before), title }))
      await page.waitForFunction(
        `document.title.includes(${JSON.stringify(title)})`,
        undefined,
        WAIT,
      )
    }
    try {
      await replyIn(page, 'c2')
      await page.keyboard.type('Typing')
      await rewrite('Rewritten once')
      await expect(page.locator('.thread-on')).toBeVisible()
      expect(await opened(page)).toBe('c2')
      expect(await page.inputValue(box('c2'))).toBe('Typing')
      await page.click('#thread-back')
      expect(await focus(page)).toBe('row c2')
      await rewrite('Rewritten twice')
      expect(await focus(page)).toBe('row c2')
    } finally {
      writeFileSync(path, before)
    }
    await page.context().close()
  })

  test('print has every sent thread, whole', async () => {
    const page = await open()
    await openThread(page, 'c2')
    for (const back of [false, true]) {
      if (back) await page.click('#thread-back')
      await page.emulateMedia({ media: 'print' })
      const sent = THREADS.filter((c) => c.sent)
      expect(await page.locator('#right .thread').filter({ visible: true }).count()).toBe(
        sent.length,
      )
      expect(
        await page.locator('#right .msg:not(.pending)').filter({ visible: true }).count(),
      ).toBe(sent.reduce((n, c) => n + 1 + (c.replies?.length ?? 0), 0))
      for (const gone of ['#thread-head', '#right .thread-open', '#right .reply-form'])
        expect(await page.locator(gone).filter({ visible: true }).count(), gone).toBe(0)
      await page.emulateMedia({ media: 'screen' })
    }
    await page.context().close()
  })
})

test.describe('a new thread', () => {
  for (const [style, init, width] of [
    ['Islands', '', 1280],
    ['Bars', BARS, 1280],
    ['Islands', '', 390],
  ] as const)
    test(`on selected words opens in the dock, then shows as the open thread: ${style}, ${width} px`, async () => {
      const page = await open({ init, width, comments: [THREADS[0]!] })
      const text = 'without a long lock'
      await select(page, text)
      await page.click('#anno-start')
      expect(await shown(page, '#panel-threads #composer')).toBe(true)
      expect(await page.locator('#composer-label').innerText()).toBe('New thread on Summary')
      expect(await page.locator('#composer-quote').innerText()).toBe(`“${text}”`)
      expect(await shown(page, '#anno')).toBe(false)
      expect(await page.evaluate<string>(`document.activeElement.closest('form').id`)).toBe(
        'composer',
      )
      // The words stay marked while the form is open.
      expect(
        await page.evaluate<string[]>(
          `[...CSS.highlights.get('parley-anno-hot')].map((r) => r.toString())`,
        ),
      ).toContain(text)
      await page.keyboard.type('Measured where?')
      await page.click('#composer button[value="send"]')
      await expect.poll(() => saved().comments.length, WAIT).toBe(2)
      const c = saved().comments[1]!
      expect(c).toMatchObject({ node: 'intro', text: 'Measured where?', selector: { exact: text } })
      expect(c.sent).toBeTruthy()
      // Open, so it says whether an agent will see it.
      expect(await opened(page)).toBe(c.id)
      expect(await shown(page, '.thread-on .pending-text')).toBe(true)
      expect(await focus(page)).toBe('thread-back')
      await page.context().close()
    })

  for (const [how, press] of [
    ['c', (page: Page) => page.keyboard.press('c')],
    ['the button', (page: Page) => page.click('#anno-start')],
  ] as const)
    test(`words dragged over with the mouse, which selects their item, are quoted: ${how}`, async () => {
      const page = await open({ comments: [THREADS[0]!] })
      // The item is selected first, and by the drag as well.
      await page.click('#left [data-node="intro"]', { position: { x: 5, y: 5 } })
      await expect(page.locator('#conv')).toBeVisible()
      await page.waitForFunction(SETTLED)
      const now = await page.evaluate<{ x: number; y: number; to: number }>(`(() => {
        const w = document.createTreeWalker(document.querySelector('#left'), NodeFilter.SHOW_TEXT);
        for (let n; (n = w.nextNode()); ) {
          const i = n.data.indexOf('without a long lock'); if (i < 0) continue;
          const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 19);
          const b = r.getClientRects()[0]; return { x: b.left + 1, y: b.top + b.height / 2, to: b.right - 1 };
        }
      })()`)
      await page.mouse.move(now.x, now.y)
      await page.mouse.down()
      await page.mouse.move(now.to, now.y, { steps: 8 })
      await page.mouse.up()
      const words = await page.evaluate<string>(`getSelection().toString().trim()`)
      expect(words).toContain('a long lock')
      expect(await page.locator('#left [data-node="intro"].on').count()).toBeGreaterThan(0)
      await press(page)
      await expect(page.locator('#composer-quote')).toHaveText(`“${words}”`)
      await page.keyboard.type('How long?')
      await page.click('#composer button[value="send"]')
      await expect.poll(() => saved().comments.length, WAIT).toBe(2)
      const c = saved().comments[1]!
      expect(c).toMatchObject({ node: 'intro', text: 'How long?', selector: { exact: words } })
      expect(Object.keys(c).slice(0, 5)).toEqual(['id', 'node', 'selector', 'text', 'at'])
      await page.context().close()
    })

  test('on an item, from an open thread: the form replaces the thread, and Esc keeps the words', async () => {
    const page = await open()
    await page.click('#left [data-node="op-type"]')
    await openThread(page, 'long')
    await page.focus('#thread-back')
    await page.keyboard.press('c')
    expect(await opened(page)).toBe('')
    expect(await shown(page, '#composer')).toBe(true)
    expect(await shown(page, '#composer-quote')).toBe(false)
    await page.keyboard.type('Not yet')
    await page.keyboard.press('Escape')
    expect(await shown(page, '#composer')).toBe(false)
    expect(await focus(page)).not.toBe('')
    await page.keyboard.press('c')
    expect(await page.inputValue('#composer textarea')).toBe('Not yet')
    await page.click('#composer button[value="draft"]')
    await expect.poll(() => saved().comments.length, WAIT).toBe(THREADS.length + 1)
    const c = saved().comments.at(-1)!
    expect(c).toMatchObject({ node: 'op-type', text: 'Not yet' })
    expect(c).not.toHaveProperty('sent')
    expect(c).not.toHaveProperty('selector')
    expect(await shown(page, '.thread-on [data-send-comment]')).toBe(true)
    await page.context().close()
  })

  test('Esc in the reading closes the form first; a dock closed another way keeps it and its words', async () => {
    const page = await open()
    const marked = () => page.evaluate<number>(`[...CSS.highlights.get('parley-anno-hot')].length`)
    await select(page, 'without a long lock')
    await page.click('#anno-start')
    await page.keyboard.type('Half')
    await page.focus('#left [data-node="intro"]')
    await page.keyboard.press('Escape')
    expect([await shown(page, '#composer'), await shown(page, '#conv')]).toEqual([false, true])
    expect(await marked()).toBe(0)
    expect(await focus(page)).toBe('intro')
    // Closed by its button, to look at the reading: the form is there when the dock comes back.
    await select(page, 'without a long lock')
    await page.click('#anno-start')
    await page.click('[data-conv-close]')
    expect(await marked()).toBeGreaterThan(0)
    await page.click('#talk')
    expect(await page.locator('#composer-quote').innerText()).toBe('“without a long lock”')
    expect(await page.inputValue('#composer textarea')).toBe('Half')
    await page.context().close()
  })

  test('other words selected while the form is open move it to them, with what is typed', async () => {
    const page = await open()
    await select(page, 'without a long lock')
    await page.click('#anno-start')
    await page.keyboard.type('About this')
    const other = 'the two code paths'
    await select(page, other)
    await page.click('#anno-start')
    expect(await page.locator('#composer-quote').innerText()).toBe(`“${other}”`)
    expect(await page.inputValue('#composer textarea')).toBe('About this')
    await page.context().close()
  })
})

test.describe('what is typed in the form stays with what it is about', () => {
  const text = (page: Page) => page.inputValue('#composer textarea')
  const quote = (page: Page) => page.locator('#composer-quote').innerText()
  // A document for each test: put back and rewritten within a second, a file looks unchanged to the server.
  let id = 'drafts'
  let n = 0
  const rewrite = (doc: ReturnType<typeof drafts>) =>
    writeFileSync(join(dir, `${id}.json`), JSON.stringify({ ...doc, id }))
  async function drafting(): Promise<Page> {
    id = `drafts-${++n}`
    rewrite(DRAFTS)
    writeFileSync(
      join(dir, `${id}.answers.json`),
      JSON.stringify({ ...emptyAnswers(id), settings: { intro: AT } }),
    )
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
    const page = cspSafe(await context.newPage()) as Page
    await page.goto(`http://127.0.0.1:${port}/d/${id}`)
    await expect(page.locator('#persist')).toHaveText('saved to server')
    await page.evaluate(
      `window.marker = 'kept'; document.querySelectorAll('#left details').forEach((d) => { d.open = true })`,
    )
    return page
  }
  const theirs = () =>
    (JSON.parse(readFileSync(join(dir, `${id}.answers.json`), 'utf8')) as Answers).comments
  /** Select words of the page and press Comment. */
  const commentOn = async (page: Page, words: string) => {
    await select(page, words)
    await page.click('#anno-start')
  }

  test('an item, another item and words each open the form with their own text', async () => {
    const page = await open()
    await page.click('#left [data-node="op-type"]')
    await page.keyboard.press('c')
    await expect.poll(() => focus(page)).toBe('TEXTAREA')
    await page.keyboard.type('On the type')
    await page.keyboard.press('Escape')
    await page.click('#left [data-node="op-add"]')
    await page.keyboard.press('c')
    expect(await text(page)).toBe('')
    await page.keyboard.type('On the column')
    // With the form still open, too.
    await commentOn(page, 'without a long lock')
    expect(await text(page)).toBe('')
    await page.keyboard.type('On the words')
    await page.keyboard.press('Escape')
    for (const [node, was] of [
      ['op-type', 'On the type'],
      ['op-add', 'On the column'],
    ] as const) {
      await page.click(`#left [data-node="${node}"]`)
      await page.focus(`#left [data-node="${node}"]`)
      await page.keyboard.press('c')
      expect(await text(page), node).toBe(was)
      await page.keyboard.press('Escape')
    }
    await commentOn(page, 'without a long lock')
    expect(await text(page)).toBe('On the words')
    // Sent or cancelled, it does not come back.
    await page.click('#composer .cancel')
    await commentOn(page, 'without a long lock')
    expect(await text(page)).toBe('')
    await page.context().close()
  })

  test('in the file viewer the form is in its side panel, Esc closes it first, and its text stays with the file', async () => {
    const page = await drafting()
    const viewing = () => shown(page, '#viewer')
    const openFile = async () => {
      await page.click('#left a[href*="notes.md"]')
      await expect(page.locator('#viewer-doc')).toContainText('The freeze starts')
    }
    const onWords = async () => {
      await page.evaluate(`(() => {
        const w = document.createTreeWalker(document.querySelector('#viewer-doc'), NodeFilter.SHOW_TEXT);
        for (let n; (n = w.nextNode()); ) { const i = n.data.indexOf('starts on Monday'); if (i >= 0) return getSelection().setBaseAndExtent(n, i, n, i + 16); }
      })()`)
      await page.click('#anno-start')
    }
    await openFile()
    await onWords()
    expect(await shown(page, '#viewer-composer #composer')).toBe(true)
    expect(await page.locator('#composer-on').innerText()).toContain('notes.md')
    expect(await quote(page)).toBe('“starts on Monday”')
    await expect(page.locator('#composer-show')).toHaveText('Show in file')
    await page.click('#composer-show')
    expect([await shown(page, '#composer'), await viewing()]).toEqual([true, true])
    await page.focus('#composer textarea')
    await page.keyboard.type('Which Monday?')
    await page.keyboard.press('Escape')
    expect([await shown(page, '#composer'), await viewing()]).toEqual([false, true])
    expect(await focus(page)).toBe('viewer-close')
    await page.keyboard.press('Escape')
    expect(await viewing()).toBe(false)
    // The file's words do not follow the form to an item of the page.
    await page.focus('#left [data-node="intro"]')
    await page.keyboard.press('Enter')
    await page.keyboard.press('c')
    expect(await shown(page, '#composer-slot #composer')).toBe(true)
    expect(await text(page)).toBe('')
    await page.keyboard.press('Escape')
    // Closed with the form open, by its button, the viewer keeps them as well.
    await openFile()
    await onWords()
    expect(await text(page)).toBe('Which Monday?')
    await page.click('#viewer-close')
    await openFile()
    await onWords()
    expect(await text(page)).toBe('Which Monday?')
    await page.click('#composer button[value="send"]')
    await expect.poll(() => theirs().length, WAIT).toBe(1)
    expect(theirs()[0]).toMatchObject({
      text: 'Which Monday?',
      selector: { type: 'TextQuoteSelector', exact: 'starts on Monday' },
    })
    expect(theirs()[0]!.node).toMatch(/^f:.*notes\.md$/)
    await page.context().close()
  })

  test('a rewrite that drops the place an open form is on, and keeps its section, puts the form on the section', async () => {
    const page = await drafting()
    await commentOn(page, 'job stands')
    expect(await quote(page)).toBe('“job stands”')
    await page.keyboard.type('Which states?')
    rewrite(drafts([column('owner', 'Who runs it.')]))
    await expect(page.locator('[data-node="jobs.state"]')).toHaveCount(0, WAIT)
    await expect(page.locator('#composer-on')).toHaveText('jobs')
    expect(await shown(page, '#composer-quote')).toBe(false)
    await expect(page.locator('#composer-note')).toHaveText(
      'What this was on is gone; it is now on the item around it',
    )
    expect(await text(page)).toBe('Which states?')
    expect(await focus(page)).toBe('TEXTAREA')
    await page.click('#composer button[value="send"]')
    await expect.poll(() => theirs().length, WAIT).toBe(1)
    // No quote of words that are gone, on an item they were never in.
    expect(theirs()[0]).toMatchObject({ node: 'jobs', text: 'Which states?' })
    expect(theirs()[0]).not.toHaveProperty('selector')
    expect(await page.evaluate<string>(`window.marker`)).toBe('kept')
    await page.context().close()
  })

  test('Send goes to the item the form names, whichever item is selected by then', async () => {
    const page = await drafting()
    const names = page.locator('#composer-on')
    await page.click('#left [data-node="jobs.state"]')
    await page.keyboard.press('c')
    const state = await names.innerText()
    await expect(page.locator('#composer textarea')).toBeFocused()
    await page.keyboard.type('Which states?')
    await page.click('#left [data-node="jobs.owner"]')
    expect(await page.locator('#left [data-node="jobs.owner"].on').count()).toBe(1)
    expect(await names.innerText()).toBe(state)
    await page.click('#composer button[value="send"]')
    await expect.poll(() => theirs().length, WAIT).toBe(1)
    expect(theirs()[0]).toMatchObject({ node: 'jobs.state', text: 'Which states?' })
    // The same once a rewrite has moved the form to the section.
    await commentOn(page, 'job stands')
    await page.keyboard.type('Where to?')
    await page.click('#left [data-node="jobs.owner"]')
    rewrite(drafts([column('owner', 'Who runs it.')]))
    await expect(names).toHaveText('jobs', WAIT)
    await page.click('#composer button[value="send"]')
    await expect.poll(() => theirs().length, WAIT).toBe(2)
    expect(theirs()[1]).toMatchObject({ node: 'jobs', text: 'Where to?' })
    expect(theirs()[1]).not.toHaveProperty('selector')
    await page.context().close()
  })

  test('a rewrite that drops the words an open form is on, and keeps their item, puts the form on the item', async () => {
    const page = await drafting()
    const reworded = (purpose: string) => {
      const doc = drafts([column('state', purpose), column('owner', 'Who runs it.')])
      rewrite(doc)
    }
    await commentOn(page, 'job stands')
    const item = await page.locator('#composer-on').innerText()
    await page.keyboard.type('Which states?')
    // Words that only move keep their quote.
    reworded('Told by the worker: where the job stands right now.')
    await expect(page.locator('#left')).toContainText('Told by the worker', WAIT)
    expect(await quote(page)).toBe('“job stands”')
    reworded('One of four values.')
    await expect(page.locator('#left')).toContainText('One of four values', WAIT)
    await expect(page.locator('#composer-quote')).toBeHidden()
    await expect(page.locator('#composer-note')).toHaveText(
      'The quoted words changed; this is now on the whole item',
    )
    expect(await page.locator('#composer-on').innerText()).toBe(item)
    expect(await text(page)).toBe('Which states?')
    expect(await focus(page)).toBe('TEXTAREA')
    await page.click('#composer button[value="send"]')
    await expect.poll(() => theirs().length, WAIT).toBe(1)
    expect(theirs()[0]).toMatchObject({ node: 'jobs.state', text: 'Which states?' })
    expect(theirs()[0]).not.toHaveProperty('selector')
    await page.context().close()
  })

  test('text kept for a place a rewrite drops moves to the message box, with its name', async () => {
    const page = await drafting()
    await commentOn(page, 'job stands')
    await page.keyboard.type('Which states?')
    await page.keyboard.press('Escape')
    // Another place has the form by then.
    await commentOn(page, 'before the plan')
    await page.keyboard.type('Which plan?')
    rewrite(drafts([column('owner', 'Who runs it.')]))
    await expect(page.locator('[data-node="jobs.state"]')).toHaveCount(0, WAIT)
    await expect(page.locator('#chat textarea')).toHaveValue(/^On “.*state.*”:\nWhich states\?$/)
    expect(await text(page)).toBe('Which plan?')
    await page.context().close()
  })
})

test('Send to agent on an open draft moves the focus to its reply box', async () => {
  const page = await open()
  await openThread(page, 'draft')
  await page.focus('.thread-on [data-send-comment]')
  await page.keyboard.press('Enter')
  await expect.poll(() => !!saved().comments.find((c) => c.id === 'draft')!.sent, WAIT).toBe(true)
  expect(await focus(page)).toBe('reply draft')
  await page.context().close()
})

test('Esc in the reading closes the open thread and leaves the focus where it is', async () => {
  const page = await open()
  await openThread(page, 'long')
  await page.focus('#left [data-node="intro"]')
  await page.keyboard.press('Escape')
  expect(await opened(page)).toBe('')
  expect(await focus(page)).toBe('intro')
  await page.context().close()
})

test('Esc with words selected drops the Comment button first, and the open thread stays', async () => {
  const page = await open()
  await openThread(page, 'long')
  await page.focus('#left [data-node="intro"]')
  await select(page, 'without a long lock')
  await expect(page.locator('#anno')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('#anno')).toBeHidden()
  expect(await opened(page)).toBe('long')
  await page.context().close()
})

test('the buttons over an open thread say what they do', async () => {
  const page = await open()
  await openThread(page, 'long')
  await expect(page.getByRole('button', { name: 'All threads' })).toBeVisible()
  await expect(page.locator('#thread-show')).toHaveAccessibleName(/^Show in page: .*enum type/i)
  await page.context().close()
})

for (const width of [1280, 390])
  test(`a wide table in a reply scrolls in its own box, with its words whole: ${width} px`, async () => {
    const row = (cell: string) => `| ${Array.from({ length: 7 }, () => cell).join(' | ')} |`
    const table = [row('Migration'), row('---'), row('backfill_in_batches')].join('\n')
    const page = await open({
      width,
      comments: [thread('t', 'intro', 'Which steps?', { replies: [agent('rt', table)] })],
    })
    await showConversation(page)
    await openThread(page, 't')
    const box = await page.evaluate<{ over: number; past: number; lines: number }>(`(() => {
      const t = document.querySelector('.thread-on .tbl'), pane = document.querySelector('#right');
      // A word cut in two has two boxes.
      const lines = (c) => { const r = document.createRange(); r.selectNodeContents(c); return new Set([...r.getClientRects()].map((b) => Math.round(b.top))).size; };
      return { over: t.scrollWidth - t.clientWidth, past: t.getBoundingClientRect().right - pane.getBoundingClientRect().right, lines: Math.max(...[...t.querySelectorAll('th, td')].map(lines)) };
    })()`)
    expect(box.over).toBeGreaterThan(100)
    expect(box.past).toBeLessThanOrEqual(0)
    expect(box.lines).toBe(1)
    await page.context().close()
  })

test('the agent chat stays one whole conversation, with its box under it', async () => {
  const page = await open({
    comments: [...THREADS, thread('all', DOC, 'Overall?', { replies: [agent('w1', 'Fine.')] })],
  })
  await showTab(page, 'doc')
  expect(await page.locator('#tab-doc').innerText()).toMatch(/^Agent chat/)
  expect(await page.locator('#docpane .msg').filter({ visible: true }).count()).toBe(2)
  expect(await shown(page, '#docpane .thread-open')).toBe(false)
  expect(await shown(page, '#chat textarea')).toBe(true)
  await page.context().close()
})

for (const width of [1280, 390])
  test(`nothing in the dock is wider than the dock, however long a quote or a word: ${width} px`, async () => {
    const quote = (exact: string) => ({ selector: { type: 'TextQuoteSelector' as const, exact } })
    const word = 'solutions/ontological/library/'.repeat(8)
    const found = 'disagree in about 0.4% of rows, enough to put cancelled orders in the VIP report'
    const page = await open({
      width,
      comments: [
        thread('found', 'intro', 'Short.', quote(found)),
        // Words the document no longer has: the quote is struck through.
        thread('gone', 'intro', LINE.repeat(3), quote(LINE.repeat(3))),
        thread('word', 'intro', word, {
          ...quote(word),
          replies: [agent('rw', `${word}\n\n\`\`\`\n${word}\n\`\`\``)],
        }),
        thread('plain', 'orders', 'No quote.'),
        thread('whole', DOC, word, { replies: [agent('rd', word)] }),
      ],
    })
    /** What reaches past the pane's right edge, and a pane that scrolls sideways. A box that scrolls or cuts its own content may hold more. */
    const wide = () =>
      page.evaluate<string[]>(`(() => {
        const panel = document.querySelector('.panel:not([hidden])'), edge = panel.getBoundingClientRect().right + 0.5, out = [];
        const held = (e) => { for (let p = e.parentElement; p && p !== panel; p = p.parentElement) if (p.id !== 'right' && getComputedStyle(p).overflowX !== 'visible') return true; return false; };
        for (const e of panel.querySelectorAll('*')) {
          if (e.closest('.sr-only') || !e.getClientRects().length) continue;
          if (e.getBoundingClientRect().right > edge && !held(e)) out.push(e.tagName + '.' + e.className);
        }
        for (const e of [panel, ...panel.querySelectorAll('#right, .thread')]) if (e.getClientRects().length && e.scrollWidth > e.clientWidth + 1) out.push('scrolls: ' + (e.id || e.dataset.comment));
        return out;
      })()`)
    await showConversation(page)
    await showTab(page, 'threads')
    expect(await page.locator('#right .thread:visible').count()).toBe(4)
    expect(await wide(), 'the list').toEqual([])
    for (const id of ['gone', 'word']) {
      await openThread(page, id)
      expect(await wide(), id).toEqual([])
      await page.click('#thread-back')
    }
    await showTab(page, 'doc')
    expect(await wide(), 'Agent chat').toEqual([])
    await page.context().close()
  })

test('the outlines by the pins fit their items as soon as the reading has moved aside', async () => {
  const page = await open()
  await page.waitForFunction(`document.querySelector('.pins .pin-box')`, undefined, WAIT)
  const gap = `(() => { const i = document.querySelector('#left [data-node="orders"]').getBoundingClientRect(); return Math.min(...[...document.querySelectorAll('.pins .pin-box')].map((b) => { const r = b.getBoundingClientRect(); return Math.abs(r.left - i.left) + Math.abs(r.right - i.right); })); })()`
  const before = await page.evaluate<number>(gap)
  // Read in the frame after the slide ends, before any redraw on a timer.
  await page.evaluate(
    `void (window.ended = new Promise((r) => document.querySelector('#left').addEventListener('transitionend', () => requestAnimationFrame(() => r(${gap})))))`,
  )
  await page.click('#talk')
  expect(await page.evaluate<number>(`window.ended`)).toBeCloseTo(before, 0)
  await page.context().close()
})

for (const [scheme, style, init, width] of [
  ['light', 'Islands', '', 1280],
  ['dark', 'Islands', '', 1280],
  ['light', 'Bars', BARS, 1280],
  ['dark', 'Bars', BARS, 1280],
  ['light', 'Islands', '', 390],
  ['dark', 'Islands', '', 390],
] as const)
  test(`no serious or critical axe issue in the list, a thread and the form: ${style}, ${scheme}, ${width} px`, async () => {
    const page = await open({ init, width })
    await page.emulateMedia({ colorScheme: scheme })
    await page.evaluate(AXE)
    const audit = async (what: string) => {
      await page.waitForFunction(SETTLED)
      expect(
        await page.evaluate<string[]>(
          `axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'], resultTypes: ['violations'] }).then((r) => r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id + ': ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))`,
        ),
        what,
      ).toEqual([])
    }
    await showConversation(page)
    await audit('list')
    await openThread(page, 'c1')
    await audit('thread')
    await page.click('#thread-back')
    if (width > 1000) {
      await select(page, 'without a long lock')
      await page.click('#anno-start')
      await audit('form')
    }
    await page.context().close()
  })
