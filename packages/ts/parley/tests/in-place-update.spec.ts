/**
 * An agent rewrite updates the open page in place, in a real browser. The reviewer keeps unsent
 * text, focus and caret, the open comment box, scroll and the selected section; new questions
 * appear without a navigation; a save still in its debounce reaches the server first, stamped with
 * the revision it was given at. Rewrites close together end on the last; one that renders the same
 * page changes nothing. A changed shell falls back to a full reload, and the error page of a
 * document broken at load reloads once it is fixed. A draft on a section the rewrite removes moves
 * to the whole-document comment. A 5xx for the document, on a doc event or during a catch-up, keeps
 * the page, shows a line that it is behind, and retries on a backoff until the fixed document is
 * swapped in; a 404 reloads. Runs under `@playwright/test`; a missing Chromium fails the run.
 *
 * With PARLEY_SHOTS=<folder> the shots tests write page shots of a reviewer mid-comment across a
 * rewrite, named with PARLEY_SHOTS_TAG (default `after`; run it on the old code with `before`).
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { chromium, expect, test } from '@playwright/test'
import { spawnRunner } from '@osdlc/command-seam'

import type { ParleyDoc } from '../src/lib/compose.ts'
import type { Answers } from '../src/lib/doc.ts'
import { questionHash } from '../src/lib/lifecycle.ts'
import { startServer, type Server } from '../src/commands/serve.ts'
import { cspSafe } from './csp-wait.ts'
import { inBars, showQuestions, showTab } from './panes.ts'

interface Page {
  goto(url: string): Promise<unknown>
  addInitScript(script: string): Promise<void>
  setViewportSize(size: { width: number; height: number }): Promise<void>
  fill(selector: string, text: string): Promise<void>
  click(selector: string): Promise<void>
  evaluate<T>(fn: string): Promise<T>
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  screenshot(opts: { path: string }): Promise<unknown>
  url(): string
  keyboard: { type(text: string, opts?: { delay: number }): Promise<void> }
  close(): Promise<void>
  clock: { install(opts: { time: number }): Promise<void>; pauseAt(time: number): Promise<void> }
}
interface Browser {
  newPage(): Promise<Page>
  close(): Promise<void>
}

let browser: Browser | undefined
test.beforeAll(async () => {
  browser = (await chromium.launch()) as unknown as Browser
})

const WHY = { id: 'why', kind: 'text', prompt: 'Why?' } as const
const HOW = {
  id: 'how',
  kind: 'text',
  prompt: 'How should section 12 handle retries?',
  about: 's12',
} as const
/** Thirty prose sections and a question; `rev` 2 lengthens section 1 (shifting what is below it), rewrites section 12 and adds a question beside it. */
const doc = (id: string, rev = 1, why: string = WHY.prompt): ParleyDoc => ({
  id,
  title: 'Demo',
  created: '2026-10-11',
  revision: rev,
  blocks: [
    ...Array.from({ length: 30 }, (_, i) => ({
      type: 'prose' as const,
      id: `s${i}`,
      text:
        i === 0
          ? 'See [the notes](docs/notes.md).'
          : rev > 1 && i === 12
            ? `Section 12, revised. The agent rewrote this section: retries now back off. ${'Revised filler. '.repeat(20)}`
            : `Section ${i}. ${'Filler text for scrolling. '.repeat(rev > 1 && i === 1 ? 90 : 30)}`,
    })),
    { type: 'question' as const, id: 'asks', questions: [{ ...WHY, prompt: why }] },
  ],
  ...(rev > 1 ? { questions: [HOW] } : {}),
})
const IDS = [
  'typing',
  'scroll',
  'scroll-islands',
  'debounce',
  'broken',
  'errorpage',
  'viewer',
  'shots',
  'rapid',
  'shell',
  'listeners',
  'note',
  'sheet',
  'same',
  'removed',
  'removed-focus',
  'removed-blank',
  'removed-same',
  'removed-ask',
  'catchup500',
  'catchup404',
  'backoff',
  'backoff-push',
  'queued',
  'chrome',
]
/** A document whose prose sections are titled `Section <n>`. */
const titled = (d: ParleyDoc): ParleyDoc => ({
  ...d,
  blocks: d.blocks.map((b) =>
    b.type === 'prose' ? { ...b, title: `Section ${b.id.slice(1)}` } : b,
  ),
})
/** `titled(doc(id, 2))` without sections 5 and 12 and without the question about section 12. */
const without = (id: string): ParleyDoc => {
  const d = titled(doc(id, 2))
  return { ...d, blocks: d.blocks.filter((b) => b.id !== 's5' && b.id !== 's12'), questions: [] }
}
/**
 * Before the page loads: a stand-in event stream that never connects, kept in `window.es`. The
 * server's events do not reach the page; a test drops and reopens it, or sends a doc event.
 */
const FAKE_STREAM = `window.EventSource = function () { window.es = this; this.close = () => {}; };`
/**
 * Record the delay of each catch-up retry the page schedules, in `window.retries`. The page is
 * minified, so no function name is left to match. A catch-up retry is the one async function the
 * page sets on a timer for 2s or more: `reread` is async too but waits at most 1.5s.
 */
const RECORD_RETRIES = `(() => {
  window.retries = []; const st = window.setTimeout;
  window.setTimeout = function (fn, ms, ...a) { if (fn && fn.constructor.name === 'AsyncFunction' && ms >= 2000) window.retries.push(ms); return st.call(this, fn, ms, ...a); };
})()`
/** The stream drops and reconnects, which catches up. */
const RECONNECT = `(() => { window.es.onerror(new Event('error')); window.es.onopen(new Event('open')); window.es.onmessage({ data: '{"kind":"listeners","on":[]}' }); })()`
/** The server announces a rewrite of this document. */
const docEvent = (id: string) =>
  `window.es.onmessage({ data: JSON.stringify({ id: '${id}', kind: 'doc' }) })`
/** A document the server cannot render: it answers 500. */
// Listed (it has a blocks array) but not renderable: an unknown block type.
const BROKEN = { title: 'Broken', blocks: [{ type: 'no-such-block', id: 'x' }] }
const FORM = '#composer'
const PERSIST = `document.querySelector('#persist').textContent === 'saved to server'`
const until = async (ok: () => boolean, ms = 30000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100))
    try {
      if (ok()) return
    } catch {}
  throw new Error('timed out')
}

test.describe('an agent rewrite updates the page in place', () => {
  let base: string
  let dir: string
  let server: Server
  let port: number
  const write = (d: ParleyDoc | object, id = (d as ParleyDoc).id) =>
    writeFileSync(join(dir, `${id}.json`), JSON.stringify(d))
  const onDisk = (id: string) =>
    JSON.parse(readFileSync(join(dir, `${id}.answers.json`), 'utf8')) as Answers

  test.beforeAll(async () => {
    test.setTimeout(30_000)
    base = mkdtempSync(join(tmpdir(), 'parley-in-place-'))
    dir = join(base, 'docs')
    mkdirSync(dir)
    for (const id of IDS) write(doc(id))
    writeFileSync(join(dir, 'notes.md'), '# Notes\n\nSome notes.\n')
    // The server serves only files git lists.
    spawnRunner('git').run(['init', '-q'], { cwd: base, env: { GIT_CONFIG_GLOBAL: '/dev/null' } })
    server = startServer({ dir, port: 0, root: base })
    port = await server.ready
  })
  test.afterAll(async () => {
    test.setTimeout(60_000)
    await browser?.close()
    await server?.close()
    rmSync(base, { recursive: true, force: true })
  })

  /** A fresh page on a document, wide enough to show the walkthrough, settled, with a marker that a navigation would drop; `init` runs before the page's own script. */
  async function open(id: string, init?: string): Promise<Page> {
    const page = await inBars(cspSafe(await browser!.newPage()))
    await page.setViewportSize({ width: 1400, height: 800 })
    if (init) await page.addInitScript(init)
    await page.goto(`http://127.0.0.1:${port}/d/${id}`)
    await page.waitForFunction(PERSIST)
    await showQuestions(page)
    await page.evaluate(`window.marker = 'kept'`)
    return page
  }
  /** Record each URL the page fetches, in `window.fetched`; `delayDoc` holds each /d/ fetch that long first. */
  const recordFetches = (page: Page, delayDoc = 0) =>
    page.evaluate(`(() => {
      window.fetched = []; const orig = window.fetch;
      window.fetch = async (u, o) => {
        window.fetched.push(String(u));
        if (${delayDoc} && String(u).startsWith('/d/')) await new Promise((r) => setTimeout(r, ${delayDoc}));
        return orig(u, o);
      };
    })()`)

  /** A page with section 12 selected and the comment box open on it, holding unsent words, the caret inside them. */
  async function midComment(id: string, theme?: string): Promise<Page> {
    const page = await inBars(cspSafe(await browser!.newPage()))
    await page.setViewportSize({ width: 1400, height: 800 })
    await page.goto(`http://127.0.0.1:${port}/d/${id}`)
    await page.waitForFunction(PERSIST)
    if (theme)
      await page.evaluate(`document.querySelector('[data-theme-choice="${theme}"]').click()`)
    await page.evaluate(`window.marker = 'kept'`)
    await page.evaluate(`document.querySelector('#left [data-node="s12"]').click()`)
    await page.waitForFunction(`document.body.classList.contains('right-open')`)
    await sleep(1000) // let the smooth scrolls settle
    await page.evaluate(`document.querySelector('#comment-here').click()`)
    await page.fill(`${FORM} textarea`, 'half a thought about retries')
    await page.evaluate(`document.querySelector('${FORM} textarea').setSelectionRange(7, 7)`)
    return page
  }
  /** Where the comment box sits in the conversation pane, and the page's own state. */
  const view = (page: Page) =>
    page.evaluate<{
      top: number
      text: string
      caret: number
      focused: boolean
      formOpen: boolean
      hash: string
      on: boolean
      marker: string | undefined
    }>(`(() => {
      const right = document.querySelector('#conv'); const ta = document.querySelector('${FORM} textarea');
      return {
        top: Math.round(ta.getBoundingClientRect().top - right.getBoundingClientRect().top),
        text: ta.value, caret: ta.selectionStart, focused: document.activeElement === ta,
        formOpen: !document.querySelector('${FORM}').hidden, hash: location.hash,
        on: document.querySelector('#node-s12').classList.contains('on'), marker: window.marker,
      };
    })()`)

  test('unsent text, focus, caret, scroll and selection survive a rewrite that adds a question', async () => {
    test.setTimeout(60000)
    const page = await midComment('typing')
    const before = await view(page)
    expect(before).toMatchObject({
      focused: true,
      caret: 7,
      formOpen: true,
      hash: '#s12',
      on: true,
    })

    write(doc('typing', 2))
    await page.waitForFunction(`document.querySelector('#q-how')`, undefined, { timeout: 30000 })
    const after = await view(page)
    // No navigation: the page's own state is still there.
    expect(after.marker).toBe('kept')
    expect(after).toMatchObject({
      text: 'half a thought about retries',
      caret: 7,
      focused: true,
      formOpen: true,
      hash: '#s12',
      on: true,
    })
    // Section 1 grew and a question was added; the box stays where it was on screen.
    expect(Math.abs(after.top - before.top)).toBeLessThanOrEqual(2)
    const text = await page.evaluate<string>(`document.querySelector('#node-s12').textContent`)
    expect(text).toContain('Section 12, revised.')
    // The new question is counted.
    expect(await page.evaluate<string>(`document.querySelector('#qbar-tally').textContent`)).toBe(
      '0 of 2 answered',
    )
    await page.close()
  })

  for (const [style, id] of [
    ['Bars', 'scroll'],
    ['Islands', 'scroll-islands'],
  ] as const)
    test(`both panes stay on the section in view, and the selection stays, when the layout above shifts: ${style}`, async () => {
      test.setTimeout(60000)
      const page = cspSafe(await browser!.newPage())
      if (style === 'Bars') await inBars(page)
      await page.setViewportSize({ width: 1400, height: 800 })
      await page.goto(`http://127.0.0.1:${port}/d/${id}`)
      await page.waitForFunction(PERSIST)
      await page.evaluate(`window.marker = 'kept'`)
      await page.evaluate(`document.querySelector('#left [data-node="s20"]').click()`)
      await page.waitForFunction(`document.body.classList.contains('right-open')`)
      await page.evaluate(
        `document.querySelector('#left [data-node="s20"]').scrollIntoView({ block: 'start' })`,
      )
      await sleep(1000) // let the smooth scrolls settle
      const where = () =>
        page.evaluate<string>(`JSON.stringify((() => {
        const at = (pane, el) => el.getBoundingClientRect().top - document.querySelector(pane).getBoundingClientRect().top;
        return {
          left: at('#left', document.querySelector('#left [data-node="s20"]')),
          right: at('#right', document.querySelector('#node-s20')),
          hash: location.hash, on: document.querySelector('#node-s20').classList.contains('on'),
          open: document.body.classList.contains('right-open'), marker: window.marker,
        };
      })())`)
      const before = await where()
      // Section 1, far above, triples in length.
      write(doc(id, 2))
      await page.waitForFunction(`document.querySelector('#q-how')`, undefined, { timeout: 30000 })
      // The page scrolls by whole pixels and the text's height is a fraction of one, so a pane may
      // land under half a pixel off. A whole pixel is an error.
      const was = JSON.parse(before) as { left: number; right: number }
      const now = JSON.parse(await where()) as { left: number; right: number }
      expect(Math.abs(now.left - was.left)).toBeLessThanOrEqual(0.5)
      expect(Math.abs(now.right - was.right)).toBeLessThanOrEqual(0.5)
      expect({ ...now, left: 0, right: 0 }).toEqual({ ...was, left: 0, right: 0 })
      expect(JSON.parse(before)).toMatchObject({
        hash: '#s20',
        on: true,
        open: true,
        marker: 'kept',
      })
      await page.close()
    })

  test('a save still in its debounce lands before the update, and the answer shows as stale', async () => {
    test.setTimeout(60000)
    const page = await inBars(cspSafe(await browser!.newPage()))
    const T0 = Date.now()
    await page.clock.install({ time: T0 })
    await page.goto(`http://127.0.0.1:${port}/d/debounce`)
    await page.waitForFunction(PERSIST)
    await showQuestions(page)
    await page.evaluate(`window.marker = 'kept'`)
    // From here the page's timers do not run, so the debounced save never fires on its own.
    await page.clock.pauseAt(T0 + 5000)
    await page.fill('[data-question-note="why"]', 'answered the old prompt')
    await page.evaluate(
      `document.querySelector('[data-question-note="why"]').setSelectionRange(3, 3)`,
    )
    write(doc('debounce', 2, 'Why, given X?'))
    await until(() => onDisk('debounce').choices.why?.note === 'answered the old prompt', 20000)
    // Stamped with the question the reviewer answered, not the rewritten one.
    expect(onDisk('debounce').choices.why?.hash).toBe(questionHash(WHY))
    expect(onDisk('debounce').choices.why?.revision).toBe(1)
    // waitForFunction polls on animation frames, which the paused clock holds; poll from here.
    for (const end = Date.now() + 30000; ; await sleep(100)) {
      const ok = await page.evaluate<boolean>(
        `document.body.textContent.includes('Why, given X?') && !!document.querySelector('#q-why .q-pill.out-of-date')`,
      )
      if (ok) break
      if (Date.now() > end) throw new Error('the rewrite did not show')
    }
    expect(
      await page.evaluate<string>(`document.querySelector('#q-why .q-flags').textContent`),
    ).toBe('Changed since you last lookedOut of date')
    expect(
      await page.evaluate<string>(`document.querySelector('[data-question-note="why"]').value`),
    ).toBe('answered the old prompt')
    expect(await page.evaluate<string>(`window.marker`)).toBe('kept')
    // Focus and caret stay in the note.
    expect(
      await page.evaluate<string>(
        `document.activeElement.dataset.questionNote + ':' + document.activeElement.selectionStart`,
      ),
    ).toBe('why:3')
    await page.close()
  })

  test('an open file viewer and its unsent comment stay open across a rewrite', async () => {
    test.setTimeout(60000)
    const page = await inBars(cspSafe(await browser!.newPage()))
    await page.goto(`http://127.0.0.1:${port}/d/viewer`)
    await page.waitForFunction(PERSIST)
    await page.evaluate(`window.marker = 'kept'`)
    await page.evaluate(`document.querySelector('a.file-link[href*="notes.md"]').click()`)
    await page.waitForFunction(`document.querySelector('#viewer-doc .viewer-text')`)
    await page.fill('#viewer-form textarea', 'about these notes')
    write(doc('viewer', 2))
    await page.waitForFunction(`document.querySelector('#q-how')`, undefined, { timeout: 30000 })
    expect(
      await page.evaluate<unknown>(
        `[window.marker, document.querySelector('#viewer').hidden, document.querySelector('#viewer-path').textContent, document.querySelector('#viewer-form textarea').value]`,
      ),
    ).toEqual(['kept', false, 'docs/notes.md', 'about these notes'])
    await page.close()
  })

  test('the error page of a document that cannot be rendered at load recovers once it is fixed', async () => {
    test.setTimeout(60000)
    write(BROKEN, 'errorpage')
    const page = await inBars(cspSafe(await browser!.newPage()))
    await page.goto(`http://127.0.0.1:${port}/d/errorpage`)
    await page.waitForFunction(
      `document.body.textContent.includes('errorpage cannot be shown yet')`,
      undefined,
      { timeout: 30000 },
    )
    write(doc('errorpage', 2))
    await page.waitForFunction(`document.querySelector('#q-how')`, undefined, { timeout: 30000 })
    await page.close()
  })

  test('a rewrite that cannot be rendered keeps the page with a line that says so, until it is fixed', async () => {
    test.setTimeout(60000)
    const page = await inBars(cspSafe(await browser!.newPage()))
    await page.goto(`http://127.0.0.1:${port}/d/broken`)
    await page.waitForFunction(PERSIST)
    await page.evaluate(`window.marker = 'kept'`)
    write({ ...BROKEN, id: 'broken' }, 'broken')
    await page.waitForFunction(`!document.querySelector('#stale').hidden`, undefined, {
      timeout: 30000,
    })
    expect(await page.evaluate<unknown>(`window.marker`)).toBe('kept')
    write(doc('broken', 2))
    await page.waitForFunction(`document.querySelector('#q-how')`, undefined, { timeout: 30000 })
    expect(
      await page.evaluate<unknown>(`[window.marker, document.querySelector('#stale').hidden]`),
    ).toEqual(['kept', true])
    await page.close()
  })

  test('rewrites close together are applied in turn, ending on the last', async () => {
    test.setTimeout(60000)
    const page = await open('rapid')
    // Hold each document fetch, so the second rewrite arrives while the first update is out.
    await recordFetches(page, 800)
    write(doc('rapid', 2))
    await page.waitForFunction(`window.fetched.some((u) => u.startsWith('/d/'))`)
    write(doc('rapid', 3, 'Why, third time?'))
    await page.waitForFunction(
      `document.body.textContent.includes('Why, third time?')`,
      undefined,
      { timeout: 30000 },
    )
    await page.waitForFunction(
      `window.fetched.filter((u) => u.startsWith('/d/')).length >= 2`,
      undefined,
      { timeout: 30000 },
    )
    const served = await (await fetch(`http://127.0.0.1:${port}/d/rapid`)).text()
    const version = /"version":"([0-9a-f]+)"/.exec(served)![1]
    expect(
      await page.evaluate<unknown>(
        `[window.marker, JSON.parse(document.getElementById('parley-data').textContent).version, !!document.querySelector('#q-how')]`,
      ),
    ).toEqual(['kept', version, true])
    await page.close()
  })

  test('a rewrite that changes the shell reloads the page', async () => {
    test.setTimeout(60000)
    const page = await open('shell')
    // The repository is part of the shell: it feeds the source links outside the live regions.
    write({ ...doc('shell', 2), repo: { remote: 'https://github.com/o/r', commit: 'abcdef1' } })
    await page.waitForFunction(`document.querySelector('#q-how')`, undefined, { timeout: 30000 })
    expect(await page.evaluate<unknown>(`window.marker`)).toBeUndefined()
    await page.close()
  })

  test('the Finish review sheet and the other-documents picker still work after a swap', async () => {
    test.setTimeout(60000)
    const page = await open('listeners')
    write(doc('listeners', 2))
    await page.waitForFunction(`document.querySelector('#q-how')`, undefined, { timeout: 30000 })
    expect(await page.evaluate<unknown>(`window.marker`)).toBe('kept')
    await page.evaluate(`document.querySelector('#finish').click()`)
    await page.waitForFunction(`!document.querySelector('#finish-sheet').hidden`)
    await page.evaluate(`document.querySelector('#finish-cancel').click()`)
    await page.waitForFunction(`document.querySelector('#finish-sheet').hidden`)
    await page.evaluate(`(() => {
      const s = document.querySelector('#docs');
      s.value = [...s.options].find((o) => o.value.endsWith('/typing')).value;
      s.dispatchEvent(new Event('change', { bubbles: true }));
    })()`)
    await until(() => page.url().endsWith('/d/typing'))
    await page.close()
  })

  test('the line, the pins and the status island follow a rewrite that adds a question', async () => {
    test.setTimeout(60000)
    const page = await open('chrome', `localStorage.setItem('parley:style', 'islands')`)
    const count = (sel: string) =>
      page.evaluate<number>(`document.querySelectorAll('${sel}').length`)
    // The one question has its place at the end of the reading: one mark and one pin.
    await page.waitForFunction(`document.querySelectorAll('#line .line-mark.q').length === 1`)
    const marks = 1
    const pins = await count('.pins .pin.q')
    expect(pins).toBe(1)
    expect(await page.evaluate<string>(`document.querySelector('#island-n').textContent`)).toBe(
      '0/1 answered',
    )
    write(doc('chrome', 2))
    await page.waitForFunction(`document.querySelector('#q-how')`, undefined, { timeout: 30000 })
    expect(await page.evaluate<unknown>(`window.marker`)).toBe('kept')
    // The new question is about section 12: one more mark on the line and one more pin beside it.
    await page.waitForFunction(
      `document.querySelectorAll('#line .line-mark.q').length === ${marks + 1}`,
      undefined,
      { timeout: 30000 },
    )
    expect(await count('.pins .pin.q')).toBe(pins + 1)
    expect(await page.evaluate<string>(`document.querySelector('#island-n').textContent`)).toBe(
      '0/2 answered',
    )
    // The fold-outs still open, and the island lists both questions.
    await page.evaluate(`document.querySelector('#island-bar').click()`)
    await page.waitForFunction(`!document.querySelector('#island-more').hidden`)
    expect(await count('#island-open a')).toBe(2)
    expect(await count('#island .qseg')).toBe(2)
    await page.close()
  })

  test('a focused question note keeps its exact text and caret across a swap', async () => {
    test.setTimeout(60000)
    const page = await open('note')
    await page.fill('[data-question-note="why"]', 'foo ')
    await page.evaluate(
      `document.querySelector('[data-question-note="why"]').setSelectionRange(4, 4)`,
    )
    write(doc('note', 2))
    await page.waitForFunction(`document.querySelector('#q-how')`, undefined, { timeout: 30000 })
    // The re-read of the answers after the swap must not trim it either.
    await sleep(500)
    expect(
      await page.evaluate<unknown>(`(() => {
        const n = document.querySelector('[data-question-note="why"]');
        return [window.marker, n.value, n.selectionStart, document.activeElement === n];
      })()`),
    ).toEqual(['kept', 'foo ', 4, true])
    await page.keyboard.type('bar')
    await until(() => onDisk('note').choices.why?.note === 'foo bar')
    await page.close()
  })

  test('an open finish sheet follows a rewrite that adds a question', async () => {
    test.setTimeout(60000)
    const page = await open('sheet')
    await page.fill('[data-question-note="why"]', 'because')
    await page.evaluate(`document.querySelector('#finish').click()`)
    await page.fill('#finish-summary', 'draft summary')
    expect(
      await page.evaluate<unknown>(
        `[document.querySelector('#finish-open-head').textContent, document.querySelector('#finish-approve').disabled]`,
      ),
    ).toEqual(['Every question is answered', false])
    write(doc('sheet', 2))
    await page.waitForFunction(`document.querySelector('#q-how')`, undefined, { timeout: 30000 })
    expect(
      await page.evaluate<unknown>(`[
        document.querySelector('#finish-sheet').hidden,
        document.querySelector('#finish-open-head').textContent,
        document.querySelector('#finish-approve').disabled,
        document.querySelector('#finish-summary').value,
        document.activeElement.id,
      ]`),
    ).toEqual([false, '1 question still open', true, 'draft summary', 'finish-summary'])
    await page.close()
  })

  test('a rewrite that renders the same page leaves it untouched', async () => {
    test.setTimeout(60000)
    const page = await open('same')
    await recordFetches(page)
    await page.evaluate(`window.held = document.querySelector('#node-s5')`)
    // Different bytes on disk, the same rendered page.
    writeFileSync(join(dir, 'same.json'), JSON.stringify(doc('same'), null, 2))
    await page.waitForFunction(
      `(() => { const i = window.fetched.findIndex((u) => u.startsWith('/d/')); return i >= 0 && window.fetched.slice(i).some((u) => u.startsWith('/log/')); })()`,
      undefined,
      { timeout: 30000 },
    )
    expect(
      await page.evaluate<unknown>(
        `[window.marker, window.held.isConnected, window.fetched.filter((u) => u.startsWith('/d/')).length]`,
      ),
    ).toEqual(['kept', true, 1])
    await page.close()
  })

  test('a story frame the rewrite removed does not hold up the new frames', async () => {
    test.setTimeout(60000)
    // A Storybook stand-in: the `slow` story never answers, the others do at once.
    const asked: string[] = []
    const sb = createServer((req, res) => {
      const u = new URL(req.url!, 'http://x')
      if (u.pathname === '/index.json') return res.end('{}')
      asked.push(u.searchParams.get('id') ?? '')
      if (u.searchParams.get('id') !== 'slow') res.end('<!doctype html><p>story</p>')
    })
    await new Promise<void>((r) => sb.listen(0, '127.0.0.1', r))
    const storybook = `http://127.0.0.1:${(sb.address() as { port: number }).port}`
    const storyDoc = (stories: string[]) => ({
      ...doc('stories'),
      storybook,
      blocks: [{ type: 'story', id: 'st', stories }, ...doc('stories').blocks],
    })
    try {
      write(storyDoc(['slow', 'next']), 'stories')
      const page = await open('stories')
      await until(() => asked.includes('slow'))
      // The rewrite drops the hanging story; its replacement must load now, not after the 15s timeout.
      write(storyDoc(['fresh']), 'stories')
      await until(() => asked.includes('fresh'), 5000)
      expect(asked).not.toContain('next')
      expect(await page.evaluate<unknown>(`window.marker`)).toBe('kept')
      await page.close()
    } finally {
      sb.closeAllConnections()
      sb.close()
    }
  })

  /**
   * Open the comment box on a section, or with the document's id the whole document's message box,
   * and type into it.
   */
  const commentOn = async (page: Page, node: string, text: string) => {
    const doc = await page.evaluate<boolean>(
      `!document.querySelector('#left [data-node="${node}"]')`,
    )
    if (doc) {
      await page.evaluate(`document.querySelector('#tab-doc').click()`)
      return page.fill('#chat textarea', text)
    }
    await page.evaluate(`document.querySelector('#left [data-node="${node}"]').click()`)
    await page.evaluate(`document.querySelector('#comment-here').click()`)
    await page.fill('#composer textarea', text)
  }
  /** The whole document's message box: its text, whether its tab is shown, whether it is focused, and the notice. */
  const general = (page: Page) =>
    page.evaluate<unknown>(`(() => {
      const ta = document.querySelector('#chat textarea'); const n = document.querySelector('#notice');
      return { text: ta.value, open: !document.querySelector('#panel-doc').hidden, focused: document.activeElement === ta, caret: ta.selectionStart, notice: n.hidden ? null : n.textContent };
    })()`)
  const gone = (page: Page, node: string) =>
    page.waitForFunction(`!document.querySelector('#node-${node}')`, undefined, { timeout: 30000 })

  test('unsent drafts on sections the rewrite removes move to the whole-document comment', async () => {
    test.setTimeout(60000)
    write(titled(doc('removed')))
    const page = await open('removed')
    await showTab(page, 'threads')
    // A sent comment on section 5, with a reply half typed under it.
    await commentOn(page, 's5', 'is this right?')
    await page.evaluate(`document.querySelector('#composer button[value="send"]').click()`)
    await page.fill('#node-s5 .reply-form textarea', 'one more thing')
    // And a comment half typed on section 12, focused.
    await commentOn(page, 's12', 'half a thought about retries')
    await until(() => onDisk('removed').comments.length === 1)
    write(without('removed'))
    await gone(page, 's12')
    expect(await page.evaluate<unknown>(`window.marker`)).toBe('kept')
    const text = 'On “Section 5”:\none more thing\n\nOn “Section 12”:\nhalf a thought about retries'
    expect(await general(page)).toEqual({
      text,
      open: true,
      focused: true,
      caret: text.length,
      notice:
        'The rewrite removed “Section 5”, “Section 12”. Your unsent text moved to the message about the whole document.',
    })
    await page.close()
  })

  test('a draft moved into the whole-document comment the reviewer is typing in is kept', async () => {
    test.setTimeout(60000)
    write(titled(doc('removed-focus')))
    const page = await open('removed-focus')
    await showTab(page, 'threads')
    // A reply half typed under a sent comment on section 5, then typing on the whole document.
    await commentOn(page, 's5', 'is this right?')
    await page.evaluate(`document.querySelector('#composer button[value="send"]').click()`)
    await page.fill('#node-s5 .reply-form textarea', 'half a thought')
    await commentOn(page, 'removed-focus', 'general typing')
    write(without('removed-focus'))
    await gone(page, 's5')
    expect(await general(page)).toMatchObject({
      text: 'general typing\n\nOn “Section 5”:\nhalf a thought',
      focused: true,
      caret: 'general typing'.length,
    })
    await page.close()
  })

  test('a blank draft on a removed section is not moved', async () => {
    test.setTimeout(60000)
    write(titled(doc('removed-blank')))
    const page = await open('removed-blank')
    await showTab(page, 'threads')
    await commentOn(page, 's12', '   ')
    write(without('removed-blank'))
    await gone(page, 's12')
    expect(await general(page)).toMatchObject({
      text: '',
      open: false,
      notice: null,
    })
    await page.close()
  })

  test('drafts on removed sections with the same title are told apart by id', async () => {
    test.setTimeout(60000)
    const same = (d: ParleyDoc): ParleyDoc => ({
      ...d,
      blocks: d.blocks.map((b) =>
        b.id === 's5' || b.id === 's12' ? { ...b, title: 'Retries' } : b,
      ),
    })
    write(same(titled(doc('removed-same'))))
    const page = await open('removed-same')
    await showTab(page, 'threads')
    // A reply half typed on section 5, and the comment box open on section 12.
    await commentOn(page, 's5', 'is this right?')
    await page.evaluate(`document.querySelector('#composer button[value="send"]').click()`)
    await page.fill('#node-s5 .reply-form textarea', 'first')
    await commentOn(page, 's12', 'second')
    write(without('removed-same'))
    await gone(page, 's12')
    expect(await general(page)).toMatchObject({
      text: 'On “Retries” (s5):\nfirst\n\nOn “Retries” (s12):\nsecond',
      notice:
        'The rewrite removed “Retries” (s5), “Retries” (s12). Your unsent text moved to the message about the whole document.',
    })
    await page.close()
  })

  test('a reply draft on a removed question moves to the whole-document comment', async () => {
    test.setTimeout(60000)
    write(doc('removed-ask', 2))
    // A text answer opens no thread; the agent's reply into it does.
    const at = new Date().toISOString()
    writeFileSync(
      join(dir, 'removed-ask.answers.json'),
      JSON.stringify({
        doc: 'removed-ask',
        updated: at,
        verdict: 'reviewing',
        comments: [],
        choices: {
          how: {
            selected: [],
            note: 'with jitter',
            at,
            replies: [{ id: 'r1', from: 'agent', text: 'Jitter how?', at }],
          },
        },
      }),
    )
    const page = await open('removed-ask')
    await page.fill('[data-reply-ask="how"] textarea', 'and a cap?')
    write({ ...doc('removed-ask', 3), questions: [] })
    await page.waitForFunction(`!document.querySelector('#q-how')`, undefined, { timeout: 30000 })
    expect(await general(page)).toMatchObject({
      text: 'On the question “How should section 12 handle retries?”:\nand a cap?',
      open: true,
    })
    await page.close()
  })

  test('a 5xx for the document during catch-up keeps the page and its unsent text, says so, and retries', async () => {
    test.setTimeout(60000)
    const page = await open('catchup500', FAKE_STREAM)
    await showTab(page, 'threads')
    await commentOn(page, 's12', 'not sent yet')
    await recordFetches(page)
    // The document breaks while the stream is down, so no doc event reaches the page.
    write(BROKEN, 'catchup500')
    await page.evaluate(RECONNECT)
    // The answers are re-read after the failed fetch, and the page says it is behind.
    await page.waitForFunction(
      `(() => { const i = window.fetched.findIndex((u) => u.startsWith('/d/')); return i >= 0 && window.fetched.slice(i).some((u) => u.startsWith('/log/')); })()`,
      undefined,
      { timeout: 30000 },
    )
    expect(
      await page.evaluate<unknown>(
        `[window.marker, document.querySelector('${FORM} textarea').value, document.querySelector('#stale').hidden]`,
      ),
    ).toEqual(['kept', 'not sent yet', false])
    // The document is fixed; the retry swaps it in and clears the line.
    write(doc('catchup500', 2))
    await page.waitForFunction(`document.querySelector('#q-how')`, undefined, { timeout: 45000 })
    expect(
      await page.evaluate<unknown>(
        `[window.marker, document.querySelector('${FORM} textarea').value, document.querySelector('#stale').hidden]`,
      ),
    ).toEqual(['kept', 'not sent yet', true])
    await page.close()
  })

  test('catch-up retries back off from 2s, doubling, and a catch-up that gets through resets it', async () => {
    test.setTimeout(60000)
    const page = await open('backoff', FAKE_STREAM + RECORD_RETRIES)
    write(BROKEN, 'backoff')
    await page.evaluate(RECONNECT)
    await page.waitForFunction(`window.retries.length >= 2`, undefined, { timeout: 45000 })
    expect(await page.evaluate<unknown>(`window.retries`)).toEqual([2000, 4000])
    write(doc('backoff', 2))
    await page.evaluate(RECONNECT)
    await page.waitForFunction(`document.querySelector('#q-how')`, undefined, { timeout: 45000 })
    write(BROKEN, 'backoff')
    await page.evaluate(RECONNECT)
    await page.waitForFunction(`window.retries.length >= 3`, undefined, { timeout: 45000 })
    expect(await page.evaluate<unknown>(`window.retries`)).toEqual([2000, 4000, 2000])
    expect(await page.evaluate<unknown>(`window.marker`)).toBe('kept')
    await page.close()
  })

  test('saves while the document is broken do not bring the catch-up forward', async () => {
    test.setTimeout(60000)
    write(doc('broken-saves', 2))
    const page = await open('broken-saves', FAKE_STREAM)
    await recordFetches(page)
    write(BROKEN, 'broken-saves')
    await page.evaluate(RECONNECT)
    await page.waitForFunction(`!document.querySelector('#stale').hidden`, undefined, {
      timeout: 30000,
    })
    const before = await page.evaluate<number>(
      `window.fetched.filter((u) => u.startsWith('/d/')).length`,
    )
    // Each keystroke is a debounced save that gets through.
    await page.click('[data-question-note="why"]')
    await page.keyboard.type('typing for a while', { delay: 150 })
    const after = await page.evaluate<number>(
      `window.fetched.filter((u) => u.startsWith('/d/')).length`,
    )
    expect(after - before).toBeLessThanOrEqual(2)
    await page.close()
  })

  test('a failing save retries on the same backoff', async () => {
    test.setTimeout(60000)
    const page = await open('backoff-push', RECORD_RETRIES)
    // Every save fails, as if the server were down.
    await page.evaluate(`(() => {
      const orig = window.fetch;
      window.fetch = (u, o) => (o && o.method === 'PUT' ? Promise.reject(new TypeError('down')) : orig(u, o));
    })()`)
    await page.fill('[data-question-note="why"]', 'unsaved')
    await page.waitForFunction(`window.retries.length >= 2`, undefined, { timeout: 30000 })
    expect(await page.evaluate<unknown>(`window.retries`)).toEqual([2000, 4000])
    await page.close()
  })

  test('a doc event queued behind a catch-up that gets a 5xx still runs, and keeps the page', async () => {
    test.setTimeout(60000)
    const page = await open('queued', FAKE_STREAM)
    // Hold each document fetch, so the doc event arrives while the catch-up is out.
    await recordFetches(page, 800)
    write(BROKEN, 'queued')
    await page.evaluate(RECONNECT)
    await page.waitForFunction(`window.fetched.some((u) => u.startsWith('/d/'))`)
    await page.evaluate(docEvent('queued'))
    await page.waitForFunction(
      `window.fetched.filter((u) => u.startsWith('/d/')).length >= 2`,
      undefined,
      { timeout: 30000 },
    )
    await page.waitForFunction(`!document.querySelector('#stale').hidden`)
    expect(await page.evaluate<unknown>(`window.marker`)).toBe('kept')
    await page.close()
  })

  test('a 404 for the document during catch-up reloads the page', async () => {
    test.setTimeout(60000)
    const page = await open('catchup404', FAKE_STREAM)
    rmSync(join(dir, 'catchup404.json'))
    await page.evaluate(RECONNECT)
    await page.waitForFunction(`window.marker === undefined`, undefined, { timeout: 30000 })
    await page.close()
  })

  test('screenshots of a catch-up that cannot load the document', async () => {
    test.skip(!process.env.PARLEY_SHOTS)
    test.setTimeout(90000)
    const shots = process.env.PARLEY_SHOTS!
    const tag = process.env.PARLEY_SHOTS_TAG ?? 'after'
    for (const theme of ['light', 'dark']) {
      const id = `shots-stale-${theme}`
      write(doc(id))
      const page = await open(id, FAKE_STREAM)
      await page.evaluate(`document.querySelector('[data-theme-choice="${theme}"]').click()`)
      await showTab(page, 'threads')
      await commentOn(page, 's12', 'not sent yet')
      await recordFetches(page)
      write(BROKEN, id)
      await page.evaluate(RECONNECT)
      await page.waitForFunction(
        `(() => { const i = window.fetched.findIndex((u) => u.startsWith('/d/')); return i >= 0 && window.fetched.slice(i).some((u) => u.startsWith('/log/')); })()`,
        undefined,
        { timeout: 30000 },
      )
      await sleep(500)
      await page.screenshot({ path: join(shots, `stale--catch-up-failed--${tag}--${theme}.png`) })
      await page.close()
    }
  })

  test('screenshots of a draft on a section the rewrite removes', async () => {
    test.skip(!process.env.PARLEY_SHOTS)
    test.setTimeout(90000)
    const shots = process.env.PARLEY_SHOTS!
    const tag = process.env.PARLEY_SHOTS_TAG ?? 'after'
    for (const theme of ['light', 'dark']) {
      const id = `shots-removed-${theme}`
      write(titled(doc(id)))
      const page = await midComment(id, theme)
      write(without(id))
      await page.waitForFunction(`!document.querySelector('#node-s12')`, undefined, {
        timeout: 30000,
      })
      await page.evaluate(
        `document.querySelector('#node-${id}').scrollIntoView({ block: 'center' })`,
      )
      await sleep(300)
      await page.screenshot({ path: join(shots, `removed--rewritten--${tag}--${theme}.png`) })
      await page.close()
    }
  })

  test('screenshots of a reviewer mid-comment across a rewrite', async () => {
    test.skip(!process.env.PARLEY_SHOTS)
    test.setTimeout(90000)
    const shots = process.env.PARLEY_SHOTS!
    const tag = process.env.PARLEY_SHOTS_TAG ?? 'after'
    for (const theme of ['light', 'dark']) {
      write(doc('shots'))
      const page = await midComment('shots', theme)
      await sleep(1000) // let the left pane's smooth scroll to section 12 settle
      await page.screenshot({ path: join(shots, `rewrite--typing--${tag}--${theme}.png`) })
      write(doc('shots', 2))
      await page.waitForFunction(`document.querySelector('#q-how')`, undefined, {
        timeout: 30000,
      })
      await sleep(1500)
      await page.screenshot({ path: join(shots, `rewrite--rewritten--${tag}--${theme}.png`) })
      await page.close()
    }
  })

  test('screenshots of a question note and an open finish sheet across a rewrite', async () => {
    test.skip(!process.env.PARLEY_SHOTS)
    test.setTimeout(90000)
    const shots = process.env.PARLEY_SHOTS!
    const tag = process.env.PARLEY_SHOTS_TAG ?? 'after'
    const fresh = async (id: string, theme: string) => {
      write(doc(id))
      const page = await inBars(cspSafe(await browser!.newPage()))
      await page.setViewportSize({ width: 1400, height: 800 })
      await page.goto(`http://127.0.0.1:${port}/d/${id}`)
      await page.waitForFunction(PERSIST)
      await showQuestions(page)
      await page.evaluate(`document.querySelector('[data-theme-choice="${theme}"]').click()`)
      return page
    }
    const rewrite = async (page: Page, id: string) => {
      write(doc(id, 2))
      await page.waitForFunction(`document.querySelector('#q-how')`, undefined, {
        timeout: 30000,
      })
      await sleep(1500)
    }
    for (const theme of ['light', 'dark']) {
      // "foo ", a rewrite, then "bar": the space must survive.
      let page = await fresh(`shots-note-${theme}`, theme)
      await page.evaluate(`document.querySelector('#q-why').scrollIntoView({ block: 'center' })`)
      await page.fill('[data-question-note="why"]', 'foo ')
      await rewrite(page, `shots-note-${theme}`)
      await page.keyboard.type('bar')
      await page.evaluate(`document.querySelector('#q-why').scrollIntoView({ block: 'center' })`)
      await sleep(300)
      await page.screenshot({ path: join(shots, `note--typed--${tag}--${theme}.png`) })
      await page.close()
      // Every question answered and the finish sheet open when a question is added.
      page = await fresh(`shots-sheet-${theme}`, theme)
      await page.fill('[data-question-note="why"]', 'because')
      await page.evaluate(`document.querySelector('#finish').click()`)
      await page.fill('#finish-summary', 'Looks right to me.')
      await rewrite(page, `shots-sheet-${theme}`)
      await page.screenshot({ path: join(shots, `sheet--rewritten--${tag}--${theme}.png`) })
      await page.close()
    }
  })
})
