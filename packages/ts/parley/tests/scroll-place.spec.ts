/**
 * Content that arrives above the reader's place does not move what they are looking at. The
 * agent writes the answers file while the page is open: a new comment, a reply under a comment,
 * a reply under a question. Each lands above the reader in the document pane or the conversation
 * pane, and the section they are reading stays at the same height on screen. Runs under
 * `@playwright/test`; a missing Chromium fails the run.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { chromium, expect, test } from '@playwright/test'

import type { ParleyDoc } from '../src/lib/compose.ts'
import type { Answers } from '../src/lib/doc.ts'
import { startServer, type Server } from '../src/commands/serve.ts'
import { cspSafe } from './csp-wait.ts'
import { inBars, showQuestions } from './panes.ts'

interface Page {
  addInitScript(script: string): Promise<void>
  goto(url: string): Promise<unknown>
  setViewportSize(size: { width: number; height: number }): Promise<void>
  evaluate<T>(fn: string): Promise<T>
  screenshot(opts: { path: string }): Promise<unknown>
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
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

const doc: ParleyDoc = {
  id: 'place',
  title: 'Place',
  created: '2026-10-21',
  blocks: [
    {
      type: 'question',
      id: 'asks',
      questions: [
        { id: 'why', kind: 'text', prompt: 'Why?' },
        ...Array.from({ length: 20 }, (_, i) => ({
          id: `q${i}`,
          kind: 'text' as const,
          prompt: `Question ${i}?`,
        })),
      ],
    },
    ...Array.from({ length: 80 }, (_, i) => ({
      type: 'prose' as const,
      id: `s${i}`,
      title: `Section ${i}`,
      text: `Section ${i}. ${'Filler text for scrolling. '.repeat(30)}`,
    })),
  ],
}
const AT = '2026-10-21T10:00:00Z'
const reply = (n: number) => `Agent words in a reply. `.repeat(n)
const comment = (id: string, node: string, replies = 0) => ({
  id,
  node,
  text: `Comment ${id}. ${'Long words in a comment. '.repeat(12)}`,
  at: '2026-10-21T10:00:00Z',
  sent: '2026-10-21T10:00:00Z',
  replies: Array.from({ length: replies }, (_, i) => ({
    id: `${id}-r${i}`,
    from: 'agent' as const,
    text: `Reply ${i}. ${'Agent words in a reply. '.repeat(10)}`,
    at: '2026-10-21T10:01:00Z',
  })),
})

/** Threads on sections 20 to 40, so the Threads tab is long enough to read down. */
const THREADS = Array.from({ length: 21 }, (_, i) => comment(`b${i + 20}`, `s${i + 20}`))
/** What the reader is on in the conversation pane, by tab. */
const ANCHOR = { threads: '#node-s30', questions: '#q-q15' }
const PANE = { threads: '#right', questions: '#qpane' }
type Tab = keyof typeof ANCHOR

/** The anchor's top edge in the window, for the section the reader is on, in each pane. */
const where = (tab: Tab) => `JSON.stringify((() => {
  const top = (sel) => Math.round(document.querySelector(sel).getBoundingClientRect().top);
  return { left: top('#left [data-node="s10"]'), right: top('${ANCHOR[tab]}') };
})())`

test.describe('content arriving above the reader', () => {
  let base: string
  let dir: string
  let server: Server
  let port: number
  const write = (a: Partial<Answers>) =>
    writeFileSync(
      join(dir, 'place.answers.json'),
      JSON.stringify({
        doc: 'place',
        updated: '2026-10-21T10:00:00Z',
        verdict: 'reviewing',
        comments: [],
        choices: {},
        ...a,
      }),
    )
  test.beforeAll(async () => {
    base = mkdtempSync(join(tmpdir(), 'parley-place-'))
    dir = join(base, 'docs')
    mkdirSync(dir)
    writeFileSync(join(dir, 'place.json'), JSON.stringify(doc))
    server = startServer({ dir, port: 0, root: base })
    port = await server.ready
  })
  test.afterAll(async () => {
    test.setTimeout(60_000)
    await browser?.close()
    await server?.close()
    rmSync(base, { recursive: true, force: true })
  })

  /** Wait until the panes' scroll positions have not changed for `quiet` ms. */
  async function settled(page: Page, quiet = 500) {
    const state = `['#left', '#right', '#qpane'].map((s) => document.querySelector(s).scrollTop).join(' ')`
    let last = ''
    let since = Date.now()
    for (const end = Date.now() + 15_000; Date.now() < end; await sleep(50)) {
      const now = await page.evaluate<string>(state)
      if (now !== last) {
        last = now
        since = Date.now()
      } else if (Date.now() - since >= quiet) return
    }
    throw new Error('the panes did not settle')
  }

  /**
   * The reader selected section 5, read the conversation pane's `tab` down to its anchor, then
   * read the document pane up to section 10. `start` is the answers file at that moment.
   */
  async function reading(start: Partial<Answers>, native = true, tab: Tab = 'threads') {
    write(start)
    const page = await inBars(cspSafe(await browser!.newPage()))
    await page.setViewportSize({ width: 1400, height: 800 })
    await page.goto(`http://127.0.0.1:${port}/d/place`)
    await page.waitForFunction(
      `document.querySelector('#persist').textContent === 'saved to server'`,
    )
    // Safari has no scroll anchoring; switching it off here tests the page's own restore.
    if (!native)
      await page.evaluate(
        `['#left', '#right', '#qpane', '#nav'].forEach((s) => { document.querySelector(s).style.overflowAnchor = 'none' })`,
      )
    await page.evaluate(`document.querySelector('#left [data-node="s5"]').click()`)
    await settled(page)
    if (tab === 'questions') await showQuestions(page)
    await page.evaluate(`(() => {
      const r = document.querySelector('${PANE[tab]}'), e = document.querySelector('${ANCHOR[tab]}');
      r.scrollTop += e.getBoundingClientRect().top - r.getBoundingClientRect().top - 100;
    })()`)
    await page.waitForFunction(`document.querySelector('${PANE[tab]}').scrollTop > 100`)
    await settled(page)
    await page.evaluate(`(() => {
      const l = document.querySelector('#left'), e = l.querySelector('[data-node="s10"]');
      l.scrollTo({ top: e.getBoundingClientRect().top - l.getBoundingClientRect().top + l.scrollTop - 100, behavior: 'instant' });
    })()`)
    await settled(page)
    return page
  }
  const SIZE = `['#left', '#right', '#qpane'].reduce((n, s) => n + document.querySelector(s).scrollHeight, 0)`

  /** `reading`, then the agent writes `arrive`; the positions before and after it lands. */
  async function arrives(
    start: Partial<Answers>,
    arrive: Partial<Answers>,
    ready: string,
    native = true,
    shot?: string,
    tab: Tab = 'threads',
    grows = true,
  ) {
    const page = await reading(start, native, tab)
    const before = JSON.parse(await page.evaluate<string>(where(tab)))
    const height = await page.evaluate<number>(SIZE)
    if (shot && !shot.endsWith('--before')) await page.screenshot({ path: `${shot}--reading.png` })
    write(arrive)
    await page.waitForFunction(ready)
    await settled(page)
    if (shot) await page.screenshot({ path: `${shot}--arrived.png` })
    const after = JSON.parse(await page.evaluate<string>(where(tab)))
    // The arrival did add content, except a reply, which its thread's row only counts.
    const added = (await page.evaluate<number>(SIZE)) - height
    if (grows) expect(added).toBeGreaterThan(50)
    else expect(Math.abs(added)).toBeLessThanOrEqual(2)
    await page.close()
    return { before, after }
  }
  const near = (a: { left: number; right: number }, b: { left: number; right: number }) => {
    expect(Math.abs(a.left - b.left)).toBeLessThanOrEqual(2)
    expect(Math.abs(a.right - b.right)).toBeLessThanOrEqual(2)
  }

  test('a new comment on an early section leaves both panes where they were', async () => {
    test.setTimeout(60_000)
    const { before, after } = await arrives(
      { comments: THREADS },
      { comments: [...THREADS, comment('c1', 's2', 1)] },
      `document.querySelector('#node-s2 .comment-list').children.length`,
    )
    near(before, after)
  })

  test('a new reply under an early comment leaves both panes where they were', async () => {
    test.setTimeout(60_000)
    const { before, after } = await arrives(
      { comments: [...THREADS, comment('c1', 's2', 1)] },
      { comments: [...THREADS, comment('c1', 's2', 4)] },
      `document.querySelectorAll('#node-s2 .msg').length > 2`,
      true,
      undefined,
      'threads',
      false,
    )
    near(before, after)
  })

  const asked = { why: { selected: [], note: 'Why this?', ask: 'Why this?', at: AT, sent: AT } }
  // Long enough to add content past the no-agent warning it replaces under the ask.
  const answered = {
    why: { ...asked.why, replies: [{ id: 'm1', from: 'agent' as const, text: reply(20), at: AT }] },
  }
  const questionReply = (native: boolean) =>
    arrives(
      { choices: asked },
      { choices: answered },
      `document.querySelector('.q-thread .msg:not(.pending)')`,
      native,
      undefined,
      'questions',
    )

  test('a reply under the question at the top leaves both panes where they were', async () => {
    test.setTimeout(60_000)
    const { before, after } = await questionReply(true)
    near(before, after)
  })

  test('with scroll anchoring off, a new comment above leaves both panes where they were', async () => {
    test.setTimeout(60_000)
    const { before, after } = await arrives(
      { comments: THREADS },
      { comments: [...THREADS, comment('c1', 's2', 1)] },
      `document.querySelector('#node-s2 .comment-list').children.length`,
      false,
    )
    near(before, after)
  })

  test('with scroll anchoring off, a new reply under an early comment leaves both panes where they were', async () => {
    test.setTimeout(60_000)
    const { before, after } = await arrives(
      { comments: [...THREADS, comment('c1', 's2', 1)] },
      { comments: [...THREADS, comment('c1', 's2', 4)] },
      `document.querySelectorAll('#node-s2 .msg').length > 2`,
      false,
      undefined,
      'threads',
      false,
    )
    near(before, after)
  })

  test('with scroll anchoring off, a reply under the question at the top leaves both panes where they were', async () => {
    test.setTimeout(60_000)
    const { before, after } = await questionReply(false)
    near(before, after)
  })

  // With PARLEY_SHOTS=<folder>: the page before and after a comment arrives above the reader,
  // named with PARLEY_SHOTS_TAG (default `after`; run it on the old code with `before`).
  const shots = process.env.PARLEY_SHOTS
  test('shots: a comment arrives above the reader', async () => {
    test.skip(!shots, 'PARLEY_SHOTS is not set')
    test.setTimeout(60_000)
    const tag = process.env.PARLEY_SHOTS_TAG ?? 'after'
    mkdirSync(shots!, { recursive: true })
    await arrives(
      { comments: THREADS },
      { comments: [...THREADS, comment('c1', 's2', 1)] },
      `document.querySelector('#node-s2 .comment-list').children.length`,
      true,
      join(shots!, `scroll-place--${tag}`),
    )
  })
})
