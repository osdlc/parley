/**
 * The page says what is true about the server, the agent and updates, in a real browser. The header
 * says whether a listener waits and no thread shows a typing row; a stopped server shows a line
 * within 5 seconds; a static page has no Send; a document left half written keeps the page with a
 * line; an update names the questions it changed and added; a broken answers file puts the server's
 * reason and the file in the pill; `comments: null` loads, and the pill says "saved to server" only
 * once the server took a save. Runs under `@playwright/test`; a missing Chromium fails the run.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { chromium, expect, test } from '@playwright/test'

import { main as answersMain } from '../src/commands/answers.ts'
import { startServer, type Server } from '../src/commands/serve.ts'
import { captureContext } from '@osdlc/cli-tool'
import type { ParleyDoc } from '../src/lib/compose.ts'
import { renderDoc } from '../src/lib/compose.ts'
import type { Answers } from '../src/lib/doc.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import { listeningDocs, startHeartbeat } from '../src/lib/listener.ts'
import { ASK_VALUE } from '../src/lib/question.ts'
import { cspSafe } from './csp-wait.ts'
import { pressIn, showQuestions, showTab } from './panes.ts'

interface Page {
  goto(url: string): Promise<unknown>
  fill(selector: string, text: string): Promise<void>
  check(selector: string): Promise<void>
  click(selector: string): Promise<void>
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  evaluate<T>(fn: string): Promise<T>
  addInitScript(script: string): Promise<void>
  on(event: 'pageerror', fn: (e: Error) => void): void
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

/** A document: `why` rewords the first question, `more` adds one, `drop` removes "How?", `ask` adds a second choice question. */
const doc = (
  id: string,
  why = 'Why?',
  { more = false, drop = false, ask = false } = {},
): ParleyDoc => ({
  id,
  title: 'Demo',
  created: '2026-10-16',
  blocks: [
    { type: 'prose', id: 'intro', text: 'Hello.' },
    {
      type: 'question',
      id: 'asks',
      questions: [
        { id: 'why', kind: 'text', prompt: why },
        ...(drop
          ? []
          : [
              {
                id: 'how',
                kind: 'single' as const,
                prompt: 'How?',
                options: [
                  { id: 'a', title: 'A' },
                  { id: 'b', title: 'B' },
                ],
              },
            ]),
        ...(ask
          ? [
              {
                id: 'which',
                kind: 'single' as const,
                prompt: 'Which?',
                options: [{ id: 'x', title: 'X' }],
              },
            ]
          : []),
        ...(more ? [{ id: 'when', kind: 'text' as const, prompt: 'When?' }] : []),
      ],
    },
  ],
})
const SENT = '2026-10-16T00:00:00.000Z'
const NOTE = '[data-question-note="why"]'
const PILL = `document.querySelector('#persist').textContent`
const SAVED = `${PILL} === 'saved to server'`
const REASON = '"comments" must be a list of objects'
/** Wait for the listener label; on a timeout, say what it showed instead. */
const listenerSays = (page: Page, text: string) =>
  page
    .waitForFunction(`document.querySelector('#listener').textContent === '${text}'`, undefined, {
      timeout: 10000,
    })
    .catch(async (e) => {
      const was = await page.evaluate<string>(
        `JSON.stringify([document.querySelector('#listener').textContent, document.querySelector('#listener').hidden, document.querySelector('#persist').textContent])`,
      )
      throw new Error(`listener label is not "${text}": ${was}; ${String(e)}`)
    })
const visible = (sel: string) =>
  `[...document.querySelectorAll(${JSON.stringify(sel)})].some((e) => e.offsetParent !== null)`

test.describe('the page says what is true', () => {
  let base: string
  let dir: string
  let server: Server
  let port = 0
  const IDS = ['listen', 'count', 'away', 'half', 'update', 'nullc', 'later']
  const file = (id: string) => join(dir, `${id}.answers.json`)
  const onDisk = (id: string) => JSON.parse(readFileSync(file(id), 'utf8')) as Answers
  const start = async () => {
    server = startServer({ dir, port, root: base })
    port = await server.ready
  }
  /** A page on id; every script error it throws lands in the returned list. */
  const open = async (id: string, init?: string) => {
    const page = cspSafe(await browser!.newPage())
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    if (init) await page.addInitScript(init)
    await page.goto(`http://127.0.0.1:${port}/d/${id}`)
    return { page, errors }
  }

  test.beforeAll(async () => {
    base = mkdtempSync(join(tmpdir(), 'parley-page-status-'))
    dir = join(base, 'docs')
    mkdirSync(dir)
    for (const id of IDS) writeFileSync(join(dir, `${id}.json`), JSON.stringify(doc(id)))
    await start()
  })
  test.afterAll(async () => {
    test.setTimeout(60_000)
    await browser?.close()
    await server?.close()
    rmSync(base, { recursive: true, force: true })
  })

  test('AC-1: with no listener the header says so and no thread shows a typing row', async () => {
    test.setTimeout(60_000)
    writeFileSync(
      file('listen'),
      JSON.stringify({
        ...emptyAnswers('listen'),
        comments: [{ id: 'c1', node: 'intro', text: 'Is this right?', at: SENT, sent: SENT }],
      }),
    )
    const { page } = await open('listen')
    await page.waitForFunction(SAVED, undefined, { timeout: 30000 })
    await listenerSays(page, 'No agent listening')
    expect(
      await page.evaluate<unknown>(
        `[document.querySelectorAll('.typing').length, document.querySelectorAll('.thread [role=status]').length, document.querySelector('.thread .pending .pending-text').textContent]`,
      ),
    ).toEqual([0, 0, 'Waiting for a reply'])
    // Which of the waiting row's two states shows: the dots, the warning.
    const shown = `[...document.querySelectorAll('.thread .pending .pending-dots, .thread .pending .pending-off')].map((e) => getComputedStyle(e).display !== 'none')`
    expect(await page.evaluate<boolean[]>(shown)).toEqual([false, true])
    expect(
      await page.evaluate<string>(
        `document.querySelector('.thread .pending-off code').textContent`,
      ),
    ).toBe('parley answers listen --wait')
    const beat = startHeartbeat(dir, 'listen')
    // The server side first, so a failure says which side was late.
    expect(listeningDocs(dir).has('listen')).toBe(true)
    await listenerSays(page, 'Agent listening')
    expect(await page.evaluate<boolean[]>(shown)).toEqual([true, false])
    beat.stop()
    expect(listeningDocs(dir).has('listen')).toBe(false)
    await listenerSays(page, 'No agent listening')
    expect(await page.evaluate<boolean[]>(shown)).toEqual([false, true])
    // Losing the agent while a thread waits is said once in the notice.
    await page.waitForFunction(
      `document.querySelector('#notice').textContent.startsWith('The agent stopped listening')`,
      undefined,
      { timeout: 5000 },
    )
    await page.close()
  })

  test('the waiting count holds only sent threads whose last message is the reviewer’s', async () => {
    test.setTimeout(60_000)
    const msg = (from: 'agent' | 'reviewer', id: string) => ({ id, from, text: id, at: SENT })
    writeFileSync(
      file('count'),
      JSON.stringify({
        ...emptyAnswers('count'),
        comments: [
          { id: 'c1', node: 'intro', text: 'sent, no reply', at: SENT, sent: SENT },
          {
            id: 'c2',
            node: 'intro',
            text: 'replied',
            at: SENT,
            sent: SENT,
            replies: [msg('agent', 'm1')],
          },
          { id: 'c3', node: 'intro', text: 'a draft', at: SENT },
          {
            id: 'c4',
            node: 'intro',
            text: 'reviewer last',
            at: SENT,
            sent: SENT,
            replies: [msg('agent', 'm2'), { ...msg('reviewer', 'm3'), sent: SENT }],
          },
        ],
        // A text answer goes with the verdict: it waits on nothing.
        choices: { why: { selected: [], note: 'Because.', at: SENT, sent: SENT } },
      }),
    )
    const { page } = await open('count')
    await page.waitForFunction(SAVED)
    await page.waitForFunction(
      `document.querySelector('#review-progress').textContent.includes('2 waiting for a reply')`,
    )
    await page.close()
  })

  test('AC-2: stopping the server shows a line within 5 seconds; it goes once the server is back', async () => {
    test.setTimeout(60_000)
    writeFileSync(
      file('away'),
      JSON.stringify({
        ...emptyAnswers('away'),
        comments: [{ id: 'c1', node: 'intro', text: 'Unsent', at: SENT }],
      }),
    )
    const { page } = await open('away')
    await page.waitForFunction(SAVED)
    await page.waitForFunction(
      `document.querySelector('#send-all').textContent === 'Send 1 to agent'`,
    )
    await server.close()
    // The server comes back even if an assertion below fails, so later tests keep a server.
    try {
      const t0 = Date.now()
      // A longer wait than the 5 s bound below, so a line that never comes fails with a clear
      // message; the elapsed-time assertion holds the 5 s promise.
      await page.waitForFunction(`!document.querySelector('#away').hidden`, undefined, {
        timeout: 20_000,
      })
      // Shown after a 2.5 s grace, so a blip the stream recovers from shows nothing.
      expect(Date.now() - t0).toBeGreaterThan(2000)
      expect(Date.now() - t0).toBeLessThanOrEqual(5000)
      expect(await page.evaluate<string>(`document.querySelector('#away').textContent`)).toContain(
        "Can't reach the server",
      )
      expect(await page.evaluate<string>(`document.querySelector('#send-all').textContent`)).toBe(
        'Queue 1 to agent',
      )
      await pressIn(page, '#finish')
      expect(
        await page.evaluate<string>(`document.querySelector('#finish-how').textContent`),
      ).toContain('goes to the agent when it is back')
      await page.click('#finish-cancel')
    } finally {
      await start()
    }
    await page.waitForFunction(`document.querySelector('#away').hidden`, undefined, {
      timeout: 15000,
    })
    await page.close()
  })

  test('AC-3: a static page has no Send button; Export is the main action and sends everything', async () => {
    test.setTimeout(60_000)
    const html = join(base, 'static.html')
    writeFileSync(html, renderDoc(doc('static', 'Why?', { ask: true })))
    const page = cspSafe(await browser!.newPage())
    await page.goto(pathToFileURL(html).href)
    await page.waitForFunction(`${PILL} === 'saved in this browser'`)
    await showQuestions(page)
    // A pick and a note beside it is a message a served page would offer to send.
    await page.check('input[data-question="how"][value="a"]')
    await page.fill('[data-question-note="how"]', 'cheaper')
    // An ask back.
    await page.check(`input[data-question="which"][value="${ASK_VALUE}"]`)
    await page.fill('[data-question-note="which"]', 'What is X?')
    await page.evaluate(`document.querySelector('#left [data-node="intro"]').click()`)
    await page.click('#comment-here')
    expect(await page.evaluate<boolean>(visible('#composer .if-static'))).toBe(true)
    await page.fill('#composer textarea', 'From a file')
    await page.click('#composer button[value="send"]')
    await page.waitForFunction(
      `[...document.querySelectorAll('.msg .text')].some((e) => e.textContent === 'From a file')`,
    )
    // Nothing to send on either tab.
    for (const tab of ['threads', 'questions'] as const) {
      await showTab(page, tab)
      for (const sel of [
        '#send-all',
        '[data-send-comment]',
        '[data-send-question]',
        '.if-served',
        'button[value="draft"]',
        '#listener',
      ])
        expect([sel, await page.evaluate<boolean>(visible(sel))]).toEqual([sel, false])
    }
    expect(await page.evaluate<boolean>(visible('.send-rule .if-static'))).toBe(true)
    expect(
      await page.evaluate<string>(`getComputedStyle(document.querySelector('#export')).color`),
    ).toBe('rgb(255, 255, 255)')
    await pressIn(page, '#finish')
    expect(await page.evaluate<string>(`document.querySelector('#finish-how').textContent`)).toBe(
      'Download your answers and give the file to the agent.',
    )
    await page.click('#finish-cancel')
    // The exported file is how they reach the agent: the listener reports the ask and the note.
    await pressIn(page, '#export')
    const exported = await page.evaluate<string>(`document.querySelector('#export-text').value`)
    await page.close()
    const out = join(base, 'exported')
    mkdirSync(out)
    writeFileSync(join(out, 'static.json'), JSON.stringify(doc('static', 'Why?', { ask: true })))
    writeFileSync(join(out, 'static.answers.json'), exported)
    const ctx = captureContext({ cwd: out })
    expect(await answersMain(['static', out, '--wait', '--timeout', '5'], ctx)).toBe(0)
    expect(ctx.io.out).toContain('[ask] which')
    expect(ctx.io.out).toContain('[note] how')
    expect(ctx.io.out).toContain('[comment]')
  })

  test('AC-4: a document left half written keeps the page and shows a line', async () => {
    test.setTimeout(60_000)
    const { page } = await open('half')
    await page.waitForFunction(SAVED)
    await page.evaluate(`window.marker = 'kept'`)
    writeFileSync(join(dir, 'half.json'), JSON.stringify(doc('half', 'Why now?')).slice(0, 60))
    await page.waitForFunction(`!document.querySelector('#stale').hidden`, undefined, {
      timeout: 15000,
    })
    expect(
      await page.evaluate<unknown>(`[window.marker, document.querySelector('#stale').textContent]`),
    ).toEqual([
      'kept',
      "Can't load the latest version of this document. Showing the last one, retrying. Why?",
    ])
    // The reason is on the server's error page.
    expect(
      await page.evaluate<string>(`document.querySelector('#stale a').getAttribute('href')`),
    ).toBe('/d/half')
    writeFileSync(join(dir, 'half.json'), JSON.stringify(doc('half', 'Why now?')))
    await page.waitForFunction(
      `document.body.textContent.includes('Why now?') && document.querySelector('#stale').hidden`,
      undefined,
      { timeout: 15000 },
    )
    expect(await page.evaluate<unknown>(`window.marker`)).toBe('kept')
    await page.close()
  })

  test('AC-5: an update that changes one question and adds one names both', async () => {
    test.setTimeout(60_000)
    const { page } = await open('update')
    await page.waitForFunction(SAVED)
    await page.evaluate(`window.marker = 'kept'`)
    writeFileSync(
      join(dir, 'update.json'),
      JSON.stringify(doc('update', 'Why, really?', { more: true })),
    )
    await page.waitForFunction(`!document.querySelector('#changes').hidden`, undefined, {
      timeout: 15000,
    })
    expect(
      await page.evaluate<unknown>(
        `[window.marker, document.querySelector('#changes .changes-text').textContent, [...document.querySelectorAll('#changes [data-go-question]')].map((a) => a.dataset.goQuestion)]`,
      ),
    ).toEqual([
      'kept',
      'Updated by the agent: 1 question changed, 1 new. Why, really? · When?',
      ['why', 'when'],
    ])
    await page.click('#changes [data-go-question="when"]')
    await page.click('#changes .changes-close')
    expect(await page.evaluate<boolean>(`document.querySelector('#changes').hidden`)).toBe(true)
    // Only a removal: the noun is still there.
    writeFileSync(
      join(dir, 'update.json'),
      JSON.stringify(doc('update', 'Why, really?', { more: true, drop: true })),
    )
    await page.waitForFunction(`!document.querySelector('#changes').hidden`, undefined, {
      timeout: 15000,
    })
    expect(
      await page.evaluate<string>(`document.querySelector('#changes .changes-text').textContent`),
    ).toBe('Updated by the agent: 1 question removed.')
    await page.close()
  })

  test('AC-6, AC-7: comments null loads; the pill names the reason and the file, and says saved only once a save lands', async () => {
    test.setTimeout(90_000)
    writeFileSync(file('nullc'), JSON.stringify({ ...emptyAnswers('nullc'), comments: null }))
    // Every text the pill shows, in order.
    const { page, errors } = await open(
      'nullc',
      `addEventListener('DOMContentLoaded', () => { window.pills = []; const p = document.querySelector('#persist'); new MutationObserver(() => window.pills.push(p.textContent)).observe(p, { childList: true, characterData: true, subtree: true }); });`,
    )
    await page.waitForFunction(`${PILL}.includes(${JSON.stringify(REASON)})`)
    await showQuestions(page)
    await page.fill(NOTE, 'typed while broken')
    // The save is refused with 500, and the pill keeps the reason.
    await page.waitForFunction(
      `Number(document.querySelector('#persist').dataset.pushes) >= 1`,
      undefined,
      { timeout: 15000 },
    )
    const pill = await page.evaluate<string>(PILL)
    expect(pill).toBe(
      `Saved in this browser only. The answers file docs/nullc.answers.json is broken: ${REASON}. Fix it and the page saves again.`,
    )
    expect(
      await page.evaluate<boolean>(
        `document.querySelector('#persist').classList.contains('broken')`,
      ),
    ).toBe(true)
    expect(await page.evaluate<string[]>(`window.pills`)).not.toContain('saved to server')
    expect(onDisk('nullc').comments).toBeNull()
    writeFileSync(file('nullc'), JSON.stringify(emptyAnswers('nullc')))
    await page.waitForFunction(SAVED, undefined, { timeout: 40000 })
    expect(onDisk('nullc').choices.why?.note).toBe('typed while broken')
    expect(errors).toEqual([])
    await page.close()
  })

  test('AC-6: a file that breaks after load puts the server’s reason in the pill at the next save', async () => {
    test.setTimeout(60_000)
    const { page } = await open('later')
    await page.waitForFunction(SAVED)
    await showQuestions(page)
    writeFileSync(file('later'), JSON.stringify({ ...emptyAnswers('later'), comments: 'x' }))
    await page.fill(NOTE, 'after it broke')
    await page.waitForFunction(
      `${PILL}.includes(${JSON.stringify(REASON)}) && ${PILL}.includes('docs/later.answers.json')`,
      undefined,
      { timeout: 15000 },
    )
    await page.close()
  })
})
