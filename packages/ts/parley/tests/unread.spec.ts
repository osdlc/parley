/**
 * New replies in a real browser: an agent reply the reviewer has not seen has a dot on its item and
 * its contents entry, a question box gets a "New reply" pill, and the header counts them. `u` and
 * the count step to the next one, back to the first after the last. A reply in view for a second is
 * seen; the reviewer's next action saves the mark, so a reload and a second tab then agree. Runs under
 * `@playwright/test`; a missing Chromium fails the run.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { chromium, expect, test } from '@playwright/test'

import type { ParleyDoc } from '../src/lib/compose.ts'
import type { Answers } from '../src/lib/doc.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import { main as answersMain } from '../src/commands/answers.ts'
import { startServer, type Server } from '../src/commands/serve.ts'
import { cspSafe } from './csp-wait.ts'
import { openThread, pressIn } from './panes.ts'

interface Page {
  goto(url: string): Promise<unknown>
  reload(): Promise<unknown>
  evaluate<T>(js: string): Promise<T>
  click(selector: string): Promise<void>
  keyboard: { press(key: string): Promise<void> }
  addInitScript(script: string): Promise<void>
  setViewportSize(size: { width: number; height: number }): Promise<void>
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  on(event: 'response', fn: (r: { url(): string; request(): { method(): string } }) => void): void
  close(): Promise<void>
}
interface Browser {
  newPage(): Promise<Page>
  close(): Promise<void>
}

let browser: Browser | undefined
test.beforeAll(async () => {
  browser = (await chromium.launch()) as unknown as Browser
})

const DOC: ParleyDoc = {
  id: 'demo',
  title: 'Demo',
  created: '2026-10-18',
  blocks: [
    { type: 'prose', id: 'intro', title: 'Overview', text: 'One answers file per document.' },
    // Long enough that the question starts below the fold, so nothing is seen before u.
    { type: 'prose', id: 'later', title: 'Later', text: 'More to read.\n\n'.repeat(60) },
    {
      type: 'question',
      id: 'asks',
      questions: [{ id: 'why', kind: 'text', prompt: 'Why one file?' }],
    },
  ],
}
const SENT = '2026-10-18T00:00:00.000Z'
const WAIT = { timeout: 45_000 }
const until = async (ok: () => boolean, ms = 45_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (ok()) return
  throw new Error('timed out')
}
/** A reviewer action (typing in the question's box): the save that carries the reply-seen marks. */
const act = (page: Page) =>
  page.evaluate<void>(`(() => {
    const n = document.querySelector('[data-question-note="why"]')
    n.value = 'one more thing'
    n.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
const count = `(document.querySelector('#unread').hidden ? 0 : parseInt(document.querySelector('#unread').textContent))`

test.describe('new replies on the page', () => {
  let base: string
  let dir: string
  let server: Server
  let port: number
  let pages: Page[] = []
  const answersFile = () => join(dir, 'demo.answers.json')
  const onDisk = () => JSON.parse(readFileSync(answersFile(), 'utf8')) as Answers
  const io = { stdout: () => {}, stderr: () => {} }
  const reply = async (to: string, text: string, id: string) =>
    expect(
      await answersMain(['demo', dir, '--reply', to, '--text', text, '--id', id], {
        io,
        cwd: dir,
        env: {},
      } as never),
    ).toBe(0)
  const settled = (page: Page) =>
    page.waitForFunction(
      `document.querySelector('#persist').textContent === 'saved to server'`,
      undefined,
      WAIT,
    )
  const open = async (noObserver = false) => {
    const page = cspSafe(await browser!.newPage())
    pages.push(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    // Without IntersectionObserver nothing is ever seen: the marks hold still while u steps.
    if (noObserver) await page.addInitScript('delete window.IntersectionObserver')
    await page.goto(`http://127.0.0.1:${port}/d/demo`)
    await settled(page)
    // The conversation pane opens by itself on a wide page; a reply in it is seen at once. Close it, so
    // a reply is seen only when u opens the pane (or the reviewer does).
    await page.evaluate(`document.body.classList.remove('right-open')`)
    await page.waitForFunction(
      `!document.querySelector('#right').checkVisibility({ opacityProperty: true, visibilityProperty: true })`,
      undefined,
      WAIT,
    )
    return page
  }

  test.beforeAll(async () => {
    test.setTimeout(30_000)
    if (!browser) throw new Error('Chromium did not launch')
    base = mkdtempSync(join(tmpdir(), 'parley-unread-'))
    dir = join(base, 'docs')
    mkdirSync(dir)
    writeFileSync(join(dir, 'demo.json'), JSON.stringify(DOC))
    server = startServer({ dir, port: 0, root: base })
    port = await server.ready
  })
  test.beforeEach(() => {
    // A sent comment on each section and a sent ask on the question: three threads to reply into.
    writeFileSync(
      answersFile(),
      JSON.stringify({
        ...emptyAnswers('demo'),
        comments: [
          { id: 'c1', node: 'intro', text: 'Is one file enough?', at: SENT, sent: SENT },
          { id: 'c2', node: 'later', text: 'And later?', at: SENT, sent: SENT },
        ],
        choices: { why: { selected: [], ask: 'What about two tabs?', at: SENT, sent: SENT } },
      }),
    )
  })
  test.afterEach(async () => {
    for (const p of pages) await p.close().catch(() => {})
    pages = []
  })
  test.afterAll(async () => {
    test.setTimeout(60_000)
    await browser?.close()
    await server?.close()
    rmSync(base, { recursive: true, force: true })
  })

  test('a reply that arrives is said in the notice, the one live region, and replies on the page at load are not', async () => {
    test.setTimeout(60_000)
    const page = await open()
    // No thread or message has a live region of its own.
    expect(
      await page.evaluate<number>(
        `document.querySelectorAll('#right [role=status], #left [role=status], [aria-live]').length`,
      ),
    ).toBe(0)
    expect(await page.evaluate<string>(`document.querySelector('#notice').textContent`)).toBe('')
    await reply('c1', 'Yes, one is enough.', 'n1')
    await page.waitForFunction(
      `document.querySelector('#notice').textContent === 'New reply from the agent'`,
      undefined,
      WAIT,
    )
    const again = await open()
    expect(await again.evaluate<number>(count)).toBe(1)
    expect(await again.evaluate<string>(`document.querySelector('#notice').textContent`)).toBe('')
  })

  test('replies that arrive while the notice is up change its count, not repeat its text', async () => {
    test.setTimeout(60_000)
    const page = await open()
    await reply('c1', 'One.', 'n1')
    await page.waitForFunction(
      `document.querySelector('#notice').textContent === 'New reply from the agent'`,
      undefined,
      WAIT,
    )
    await reply('why', 'Two.', 'n2')
    await page.waitForFunction(
      `document.querySelector('#notice').textContent === '2 new replies from the agent'`,
      undefined,
      WAIT,
    )
  })

  test('a reply is marked until seen, u and the count step to it, a reload keeps it seen', async () => {
    test.setTimeout(120_000)
    const page = await open()
    expect(await page.evaluate<number>(count)).toBe(0)

    // AC-1: the item and its contents entry get a dot, and the count goes up by one.
    await reply('c1', 'Yes, one is enough.', 'r1')
    await page.waitForFunction(`${count} === 1`, undefined, WAIT)
    expect(await page.evaluate<string>(`document.querySelector('#unread').textContent`)).toBe(
      '1 new reply',
    )
    expect(
      await page.evaluate<boolean>(
        `document.querySelector('#nav .nav-item[data-node="intro"]').classList.contains('unread') && document.querySelector('.node[data-node="intro"]').classList.contains('unread') && !!document.querySelector('.msg.unread[data-msg="r1"]')`,
      ),
    ).toBe(true)

    // AC-5: a question with a new reply has a badge on its box, and the Questions tab and the
    // conversation button carry a dot.
    await reply('why', 'Each tab merges its own edits.', 'r2')
    await page.waitForFunction(`${count} === 2`, undefined, WAIT)
    expect(
      await page.evaluate<boolean>(
        `!!document.querySelector('#q-why .q-pill.unread') && document.querySelector('#tab-questions').classList.contains('unread') && document.querySelector('#talk').classList.contains('unread') && document.querySelector('#island-new').textContent === '2 new'`,
      ),
    ).toBe(true)

    // AC-2, AC-6: u moves focus to the first new reply in page order; the count goes to the next.
    const order = await page.evaluate<string[]>(
      `[...document.querySelectorAll('.msg.unread[data-msg]')].map((m) => m.dataset.msg)`,
    )
    await page.keyboard.press('u')
    expect(await page.evaluate<string>(`document.activeElement.dataset.msg`)).toBe(order[0]!)

    // AC-3: in view for a second, it is seen: its marks clear and the count goes down.
    await page.waitForFunction(`${count} === 1`, undefined, WAIT)
    await pressIn(page, '#unread')
    expect(await page.evaluate<string>(`document.activeElement.dataset.msg`)).toBe(order[1]!)
    await page.waitForFunction(`${count} === 0`, undefined, WAIT)
    expect(
      await page.evaluate<boolean>(
        `!document.querySelector('.msg.unread, .nav-item.unread, .node.unread, .q-pill.unread, [role="tab"].unread, #talk.unread')`,
      ),
    ).toBe(true)
    // Seeing a reply writes nothing; the reviewer's next action carries the mark.
    await act(page)
    await page.waitForFunction(
      `Number(document.querySelector('#persist').dataset.pushes) >= 1`,
      undefined,
      WAIT,
    )
    await until(() => Object.keys(onDisk().seenReplies ?? {}).length === 2)
    const seen = onDisk().seenReplies!
    expect(Object.keys(seen).sort()).toEqual(['r1', 'r2'])

    await page.reload()
    await settled(page)
    expect(await page.evaluate<number>(count)).toBe(0)
    expect(await page.evaluate<boolean>(`!!document.querySelector('.msg[data-msg="r1"]')`)).toBe(
      true,
    )
    expect(await page.evaluate<boolean>(`!document.querySelector('.msg.unread')`)).toBe(true)
    // The server stamps the time a mark was first given, and keeps it.
    expect(onDisk().seenReplies).toEqual(seen)
  })

  test('u wraps back to the first new reply after the last', async () => {
    test.setTimeout(120_000)
    const page = await open(true)
    await reply('c1', 'First.', 'w1')
    await reply('c2', 'Second.', 'w2')
    await page.waitForFunction(`${count} === 2`, undefined, WAIT)
    await page.keyboard.press('u')
    expect(await page.evaluate<string>(`document.activeElement.dataset.msg`)).toBe('w1')
    await page.keyboard.press('u')
    expect(await page.evaluate<string>(`document.activeElement.dataset.msg`)).toBe('w2')
    await page.keyboard.press('u')
    expect(await page.evaluate<string>(`document.activeElement.dataset.msg`)).toBe('w1')
    expect(await page.evaluate<string>(`document.querySelector('#notice').textContent`)).toBe(
      'Back to the first new reply',
    )
    // u typed into a reply is a letter, not a step.
    await page.click('.reply-form[data-reply-comment="c1"] textarea')
    await page.keyboard.press('u')
    expect(await page.evaluate<string>(`document.activeElement.value`)).toBe('u')
  })

  test('two tabs agree on the count after one of them sees a reply', async () => {
    test.setTimeout(120_000)
    const a = await open()
    // b cannot see anything itself: its count can only drop by reading a's marks.
    const b = await open(true)
    await reply('c2', 'Seen in one tab.', 't1')
    await a.waitForFunction(`${count} === 1`, undefined, WAIT)
    await b.waitForFunction(`${count} === 1`, undefined, WAIT)
    await a.keyboard.press('u')
    await a.waitForFunction(`${count} === 0`, undefined, WAIT)
    // a's next action saves the mark; b then reads it.
    await act(a)
    await b.waitForFunction(`${count} === 0`, undefined, WAIT)
    expect(await b.evaluate<boolean>(`!document.querySelector('.msg.unread')`)).toBe(true)
    await until(() => Object.keys(onDisk().seenReplies ?? {}).length === 1)
    expect(Object.keys(onDisk().seenReplies ?? {})).toEqual(['t1'])
  })

  test('a reply sent as the page opens still shows', async () => {
    test.setTimeout(120_000)
    const page = cspSafe(await browser!.newPage())
    pages.push(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    // Sent when the page's own read of the answers returns: before its event stream has connected.
    let sent: Promise<void> | undefined
    page.on('response', (r) => {
      if (!sent && r.request().method() === 'GET' && r.url().endsWith('/a/demo'))
        sent = reply('c1', 'Sent while the page opens.', 'e1')
    })
    await page.goto(`http://127.0.0.1:${port}/d/demo`)
    await until(() => !!sent)
    await sent
    await page.waitForFunction(`!!document.querySelector('.msg[data-msg="e1"]')`, undefined, WAIT)
  })

  test('a reply taller than two screens is seen', async () => {
    test.setTimeout(120_000)
    const page = await open()
    await reply('c1', 'A long answer. '.repeat(1500), 'big')
    await page.waitForFunction(`${count} === 1`, undefined, WAIT)
    // u opens the closed pane on it.
    await page.keyboard.press('u')
    const tall = await page.evaluate<number>(
      `document.querySelector('.msg[data-msg="big"]').getBoundingClientRect().height`,
    )
    expect(tall).toBeGreaterThan(1800)
    await page.waitForFunction(`${count} === 0`, undefined, WAIT)
    await act(page)
    await until(() => Object.keys(onDisk().seenReplies ?? {}).includes('big'))
  })

  test('a tall reply scrolled in by hand is seen', async () => {
    test.setTimeout(120_000)
    const page = await open()
    await reply('c1', 'A long answer. '.repeat(1500), 'big')
    await page.waitForFunction(`${count} === 1`, undefined, WAIT)
    // Open its thread with the reply well below the fold, then scroll to it in small steps, as a wheel does.
    await openThread(page, 'c1')
    await page.evaluate(`(() => {
      const r = document.querySelector('#right'), d = document.createElement('div')
      d.style.height = '3000px'; d.style.flex = 'none'; r.insertBefore(d, r.children[0])
      r.scrollTop = 0
    })()`)
    await page.waitForFunction(
      `document.querySelector('#right').checkVisibility({ opacityProperty: true, visibilityProperty: true })`,
      undefined,
      WAIT,
    )
    await sleep(500)
    const geo = () =>
      page.evaluate<{ pane: number; vis: number }>(`(() => {
        const r = document.querySelector('#right'), m = document.querySelector('.msg[data-msg="big"]')
        const a = r.getBoundingClientRect(), b = m.getBoundingClientRect()
        return { pane: r.clientHeight, vis: Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)) }
      })()`)
    await page.evaluate(`(() => {
      const r = document.querySelector('#right'), m = document.querySelector('.msg[data-msg="big"]')
      r.scrollTop += m.getBoundingClientRect().top - r.getBoundingClientRect().bottom - 20
    })()`)
    expect((await geo()).vis).toBe(0)
    for (let i = 0; i < 400; i++) {
      await page.evaluate(`document.querySelector('#right').scrollBy(0, 40)`)
      await sleep(30)
      const g = await geo()
      if (g.vis > 0.6 * g.pane) break
    }
    const g = await geo()
    expect(g.vis).toBeGreaterThan(0.5 * g.pane)
    expect(g.vis).toBeLessThan(0.8 * g.pane + 40)
    await page.waitForFunction(`${count} === 0`, undefined, WAIT)
    await act(page)
    await until(() => Object.keys(onDisk().seenReplies ?? {}).includes('big'))
  })

  test('a reply in a closed pane is not seen', async () => {
    test.setTimeout(120_000)
    const page = await open()
    await reply('c1', 'Behind the closed pane.', 'h1')
    await page.waitForFunction(`${count} === 1`, undefined, WAIT)
    expect(
      await page.evaluate<boolean>(
        `document.querySelector('.msg[data-msg="h1"]').checkVisibility({ opacityProperty: true, visibilityProperty: true })`,
      ),
    ).toBe(false)
    await sleep(2500)
    expect(await page.evaluate<number>(count)).toBe(1)
    expect(onDisk().seenReplies ?? {}).toEqual({})
  })

  test('a reply the reviewer wrote after counts as seen', async () => {
    test.setTimeout(120_000)
    const at = '2026-10-18T00:01:00.000Z'
    writeFileSync(
      answersFile(),
      JSON.stringify({
        ...emptyAnswers('demo'),
        comments: [
          {
            id: 'c1',
            node: 'intro',
            text: 'Is one file enough?',
            at: SENT,
            sent: SENT,
            replies: [
              { from: 'agent', id: 'old', text: 'Yes.', at },
              { id: 'rv', from: 'reviewer', text: 'Thanks.', at },
              { from: 'agent', id: 'fresh', text: 'One more thing.', at },
            ],
          },
        ],
      }),
    )
    const page = await open(true)
    expect(await page.evaluate<number>(count)).toBe(1)
    expect(
      await page.evaluate<boolean>(
        `!document.querySelector('.msg[data-msg="old"]').classList.contains('unread') && document.querySelector('.msg[data-msg="fresh"]').classList.contains('unread')`,
      ),
    ).toBe(true)
  })
})
