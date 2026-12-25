/**
 * The reviewer reopens questions in a real browser: one the agent closed and one they answered.
 * Each clears back to open in the answers file with the old answer in history, and reaches the
 * agent as a reopen. Runs under `@playwright/test`; a missing Chromium fails the run.
 *
 * A save still in the page's 150 ms debounce when a document rewrite arrives is sent before the
 * page updates, and an update waits for a save already on its way rather than cancelling it.
 *
 * With PARLEY_SHOTS=<folder> it also writes the before and after screenshots of both questions,
 * light and dark, for the PR's review gallery.
 */
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { chromium, expect, test } from '@playwright/test'

import { addReply, allQuestions, sentItems } from '../src/lib/answers.ts'
import type { ParleyDoc } from '../src/lib/compose.ts'
import type { Answers } from '../src/lib/doc.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import { main as answersMain } from '../src/commands/answers.ts'
import { startServer, type Server } from '../src/commands/serve.ts'
import { cspSafe } from './csp-wait.ts'
import { showQuestions } from './panes.ts'

interface Page {
  goto(url: string): Promise<unknown>
  evaluate(js: string): Promise<unknown>
  click(selector: string): Promise<void>
  emulateMedia(opts: { colorScheme: 'light' | 'dark' }): Promise<void>
  locator(selector: string): { screenshot(opts: { path: string }): Promise<unknown> }
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
  clock: { install(opts: { time: number }): Promise<void>; pauseAt(time: number): Promise<void> }
  route(
    url: string,
    handler: (route: { request(): { method(): string }; continue(): Promise<void> }) => unknown,
  ): Promise<void>
}
interface Browser {
  newPage(): Promise<Page>
  close(): Promise<void>
}
interface Launch {
  newPage(opts: { viewport: { width: number; height: number } }): Promise<Page>
}

let browser: Browser | undefined
test.beforeAll(async () => {
  browser = (await chromium.launch()) as unknown as Browser
})

const OPTIONS = [
  { id: 'a', title: 'A' },
  { id: 'b', title: 'B' },
]
const DOC: ParleyDoc = {
  id: 'demo',
  title: 'Demo',
  created: '2026-10-11',
  blocks: [
    { type: 'prose', id: 'intro', text: 'Hello.' },
    {
      type: 'question',
      id: 'asks',
      questions: [
        {
          id: 'settled',
          kind: 'single',
          prompt: 'Which one?',
          options: OPTIONS,
          status: 'closed',
          resolution: 'A it is.',
        },
        { id: 'picked', kind: 'single', prompt: 'And here?', options: OPTIONS },
      ],
    },
  ],
}
const EARLIER = '2026-10-01T00:00:00.000Z'

/** Element shots of both questions in both themes, when PARLEY_SHOTS names a folder. */
async function shoot(page: Page, when: 'before' | 'after') {
  const out = process.env.PARLEY_SHOTS
  if (!out) return
  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme })
    await sleep(200)
    for (const [id, name] of [
      ['settled', 'closed-question'],
      ['picked', 'answered-question'],
    ])
      await page
        .locator(`#q-${id}`)
        .screenshot({ path: join(out, `${name}--${when}--${theme}.png`) })
  }
  await page.emulateMedia({ colorScheme: 'light' })
}

const until = async (ok: () => boolean, ms = 15000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (ok()) return
  throw new Error('timed out')
}

test.describe('reopening a question on the page', () => {
  let base: string
  let dir: string
  let server: Server
  let port: number
  const answersFile = () => join(dir, 'demo.answers.json')
  const onDisk = () => JSON.parse(readFileSync(answersFile(), 'utf8')) as Answers

  test.beforeAll(async () => {
    test.setTimeout(30000)
    if (!browser) throw new Error('Chromium did not launch')
    base = mkdtempSync(join(tmpdir(), 'parley-reopen-'))
    dir = join(base, 'docs')
    mkdirSync(dir)
    writeFileSync(join(dir, 'demo.json'), JSON.stringify(DOC))
    writeFileSync(join(dir, 'flush.json'), JSON.stringify({ ...DOC, id: 'flush' }))
    writeFileSync(join(dir, 'inflight.json'), JSON.stringify({ ...DOC, id: 'inflight' }))
    writeFileSync(
      answersFile(),
      JSON.stringify({
        ...emptyAnswers('demo'),
        choices: {
          settled: { selected: ['a'], at: EARLIER, revision: 1 },
          // Sent with an earlier verdict: Reopen shows only on an answer that reached the agent.
          picked: { selected: ['b'], at: EARLIER, revision: 1, sent: EARLIER },
        },
      }),
    )
    server = startServer({ dir, port: 0, root: base })
    port = await server.ready
  })
  test.afterAll(async () => {
    test.setTimeout(60_000)
    // The browser first, so its pages' connections are gone before the server waits on them.
    await browser?.close()
    await server?.close()
    if (base) rmSync(base, { recursive: true, force: true })
  })

  test('a closed and an answered question clear to open, keep the old answer, and reach the agent', async () => {
    test.setTimeout(90000)
    const page = cspSafe(
      await (browser as unknown as Launch).newPage({
        viewport: { width: 1280, height: 1100 },
      }),
    )
    await page.goto(`http://127.0.0.1:${port}/d/demo`)
    await showQuestions(page)
    await page.waitForFunction(
      `document.querySelector('#persist').textContent === 'saved to server'`,
    )
    await shoot(page, 'before')

    await page.click('[data-reopen-question="settled"]')
    await until(() => !!onDisk().choices.settled?.reopened)
    const settled = onDisk().choices.settled!
    expect(settled.selected).toEqual([])
    expect(settled.reopened).toMatchObject({ closed: true, resolution: 'A it is.' })
    expect(settled.history?.map((h) => h.selected)).toEqual([['a']])
    // The form comes out from under the closed disclosure and takes an answer again.
    await page.waitForFunction(
      `!document.querySelector('#q-settled').classList.contains('closed') && !document.querySelector('#q-settled input[value="b"]').disabled`,
    )

    await page.click('[data-reopen-question="picked"]')
    await until(() => !!onDisk().choices.picked?.reopened)
    const picked = onDisk().choices.picked!
    expect(picked.selected).toEqual([])
    expect(picked.reopened).toEqual({ at: picked.reopened!.at, revision: 1, cleared: EARLIER })
    expect(picked.history?.map((h) => h.selected)).toEqual([['b']])

    const pending = sentItems(onDisk(), allQuestions(DOC), 1).filter((i) => !i.replied)
    expect(pending.map((i) => `${i.kind} ${i.id}`).sort()).toEqual([
      'reopen picked',
      'reopen settled',
    ])

    // The agent's reply into a reopened question shows under it.
    const a = onDisk()
    addReply(a, 'settled', {
      id: 'r-settled',
      from: 'agent',
      text: 'Open again; say which.',
      at: new Date().toISOString(),
    })
    writeFileSync(answersFile(), JSON.stringify(a))
    await page.waitForFunction(
      `(() => { const t = document.querySelector('#q-settled .q-thread'); return !!t && !t.hidden && t.textContent.includes('Open again; say which.') })()`,
      undefined,
      { timeout: 20000 },
    )
    await shoot(page, 'after')

    // A new answer keeps the reopen mark, so the closed question stays open.
    await page.click('#q-settled input[value="b"]')
    await until(() => onDisk().choices.settled?.selected[0] === 'b')
    expect(onDisk().choices.settled!.reopened).toMatchObject({ closed: true })

    // A new revision settles the reopen: the question is closed again, same resolution and all.
    writeFileSync(join(dir, 'demo.json'), JSON.stringify({ ...DOC, revision: 2 }))
    await page.waitForFunction(
      `document.querySelector('#q-settled').classList.contains('closed') && !document.querySelector('#q-settled .reopen-q').hidden`,
      undefined,
      { timeout: 20000 },
    )
  })

  test('--new-round on a review with no verdict changes nothing, so no unsent answer shows Reopen', async () => {
    test.setTimeout(60000)
    // A committed review, back to reviewing with nothing ever sent.
    const id = 'bookshop-launch-recut'
    const docs = join(import.meta.dirname, 'fixtures/review-pages')
    copyFileSync(join(docs, `${id}.json`), join(dir, `${id}.json`))
    const a = JSON.parse(readFileSync(join(docs, `${id}.answers.json`), 'utf8')) as Answers
    a.verdict = 'reviewing'
    delete a.finished
    delete a.summary
    delete a.roundStartedAt
    for (const c of Object.values(a.choices)) {
      delete c.sent
      delete c.ask
      delete c.replies
    }
    for (const c of a.comments) {
      delete c.sent
      delete c.replies
    }
    const file = join(dir, `${id}.answers.json`)
    writeFileSync(file, JSON.stringify(a))
    let out = ''
    const io = { stdout: (t: string) => void (out += t), stderr: () => {} }
    const reopen = () =>
      answersMain([id, dir, '--new-round'], { io, cwd: dir, env: { PARLEY_HINTS: '0' } } as never)
    expect(await reopen()).toBe(0)
    expect(out).toBe(
      `no verdict to clear: ${id} is still in its round; wait for the reviewer to finish\n`,
    )
    const once = readFileSync(file, 'utf8')
    expect((JSON.parse(once) as Answers).roundStartedAt).toBeUndefined()
    // A second reopen in the same round is a no-op too.
    expect(await reopen()).toBe(0)
    expect(readFileSync(file, 'utf8')).toBe(once)

    const page = cspSafe(await browser!.newPage())
    await page.goto(`http://127.0.0.1:${port}/d/${id}`)
    await showQuestions(page)
    await page.waitForFunction(
      `document.querySelector('#persist').textContent === 'saved to server'`,
    )
    const shown = (await page.evaluate(
      `[...document.querySelectorAll('[data-reopen-question]')].filter((b) => !b.hidden).map((b) => b.dataset.reopenQuestion)`,
    )) as string[]
    // Only a question the agent closed offers Reopen; no answer reached the agent.
    const closed = (await page.evaluate(
      `[...document.querySelectorAll('.question.closed')].map((q) => q.dataset.question)`,
    )) as string[]
    expect(shown.sort()).toEqual(closed.sort())
    expect(closed.length).toBeGreaterThan(0)
    expect(closed.length).toBeLessThan(7)
  })

  test('--new-round after a verdict clears it and stamps roundStartedAt once per round', async () => {
    writeFileSync(join(dir, 'verdict.json'), JSON.stringify({ ...DOC, id: 'verdict' }))
    const file = join(dir, 'verdict.answers.json')
    let out = ''
    const io = { stdout: (t: string) => void (out += t), stderr: () => {} }
    const reopen = () =>
      answersMain(['verdict', dir, '--new-round'], {
        io,
        cwd: dir,
        env: { PARLEY_HINTS: '0' },
      } as never)
    writeFileSync(
      file,
      JSON.stringify({
        ...emptyAnswers('verdict'),
        verdict: 'changes-requested',
        finished: EARLIER,
        summary: 's',
      }),
    )
    expect(await reopen()).toBe(0)
    expect(out).toBe('new round verdict\n')
    const first = JSON.parse(readFileSync(file, 'utf8')) as Answers
    expect(first).toMatchObject({ verdict: 'reviewing' })
    expect(first.finished).toBeUndefined()
    expect(first.summary).toBeUndefined()
    expect(typeof first.roundStartedAt).toBe('string')
    expect(await reopen()).toBe(0)
    expect(out).toBe(
      'new round verdict\nno verdict to clear: verdict is still in its round; wait for the reviewer to finish\n',
    )
    expect((JSON.parse(readFileSync(file, 'utf8')) as Answers).roundStartedAt).toBe(
      first.roundStartedAt,
    )
  })

  test('a save still in its debounce is sent before a document rewrite updates the page', async () => {
    test.setTimeout(60000)
    const page = cspSafe(
      await (browser as unknown as Launch).newPage({
        viewport: { width: 1280, height: 1100 },
      }),
    )
    const T0 = Date.now()
    await page.clock.install({ time: T0 })
    await page.goto(`http://127.0.0.1:${port}/d/flush`)
    await showQuestions(page)
    await page.waitForFunction(
      `document.querySelector('#persist').textContent === 'saved to server'`,
    )
    // From here the page's timers do not run, so the click's debounced save never fires on its own.
    await page.clock.pauseAt(T0 + 5000)
    await page.click('#q-picked input[value="a"]')
    writeFileSync(join(dir, 'flush.json'), JSON.stringify({ ...DOC, id: 'flush', revision: 2 }))
    const flushed = () =>
      JSON.parse(readFileSync(join(dir, 'flush.answers.json'), 'utf8')) as Answers
    await until(() => {
      try {
        return flushed().choices.picked?.selected[0] === 'a'
      } catch {
        return false
      }
    }, 20000)
  })

  test('a document rewrite during a save waits for it instead of cancelling it', async () => {
    test.setTimeout(60000)
    const page = cspSafe(
      await (browser as unknown as Launch).newPage({
        viewport: { width: 1280, height: 1100 },
      }),
    )
    await page.goto(`http://127.0.0.1:${port}/d/inflight`)
    await showQuestions(page)
    await page.waitForFunction(
      `document.querySelector('#persist').textContent === 'saved to server'`,
    )
    // Hold each PUT for 1.5s; the rewrite lands while the click's save is held.
    let held = false
    await page.route('**/a/inflight', async (route) => {
      if (route.request().method() === 'PUT') {
        if (!held) {
          held = true
          writeFileSync(
            join(dir, 'inflight.json'),
            JSON.stringify({ ...DOC, id: 'inflight', revision: 2 }),
          )
        }
        await sleep(1500)
      }
      await route.continue().catch(() => {})
    })
    await page.click('#q-picked input[value="a"]')
    const saved = () =>
      JSON.parse(readFileSync(join(dir, 'inflight.answers.json'), 'utf8')) as Answers
    await until(() => {
      try {
        return saved().choices.picked?.selected[0] === 'a'
      } catch {
        return false
      }
    }, 20000)
  })
})
