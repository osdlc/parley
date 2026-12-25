/**
 * A note beside a chosen option, sent again after the agent replied, waits on the page like the
 * CLI says it does: "Waiting for a reply" under it, mark "sent", and the Finish count of threads
 * awaiting the agent includes it. Runs under `@playwright/test`.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium, expect, test } from '@playwright/test'

import type { ParleyDoc } from '../src/lib/compose.ts'
import type { Answers, Question } from '../src/lib/doc.ts'
import { emptyAnswers } from '../src/lib/doc.ts'
import { questionHash } from '../src/lib/lifecycle.ts'
import { startServer, type Server } from '../src/commands/serve.ts'
import { cspSafe } from './csp-wait.ts'
import { showQuestions } from './panes.ts'

const Q: Question = {
  id: 'q1',
  kind: 'single',
  prompt: 'Keep it?',
  options: [
    { id: 'a', title: 'A' },
    { id: 'b', title: 'B' },
  ],
}
const doc = (id: string): ParleyDoc => ({
  id,
  title: 'Demo',
  created: '2026-10-17',
  revision: 1,
  blocks: [{ type: 'question', id: 'asks', questions: [Q] }],
})
const T = (m: number) => `2026-10-17T09:0${m}:00.000Z`
const seeded = (id: string, resent: boolean): Answers => ({
  ...emptyAnswers(id),
  choices: {
    q1: {
      selected: ['a'],
      note: 'why?',
      at: T(0),
      hash: questionHash(Q),
      revision: 1,
      sent: resent ? T(3) : T(0),
      replies: [{ id: 'a1', from: 'agent', text: 'Because.', at: T(1) }],
    },
  },
  seen: { q1: questionHash(Q) },
  seenReplies: { a1: T(2) },
})

test('a note sent again after the agent replied shows as waiting; an answered one shows replied', async () => {
  test.setTimeout(60000)
  const base = mkdtempSync(join(tmpdir(), 'parley-resent-'))
  const dir = join(base, 'docs')
  mkdirSync(dir)
  for (const [id, resent] of [
    ['answered', false],
    ['resent', true],
  ] as const) {
    writeFileSync(join(dir, `${id}.json`), JSON.stringify(doc(id)))
    writeFileSync(join(dir, `${id}.answers.json`), JSON.stringify(seeded(id, resent)))
  }
  const server: Server = startServer({ dir, port: 0, root: base })
  const port = await server.ready
  const browser = await chromium.launch()
  try {
    const mark = async (id: string) => {
      const page = cspSafe(await browser.newPage({ viewport: { width: 1280, height: 1000 } }))
      await page.goto(`http://127.0.0.1:${port}/d/${id}`)
      await showQuestions(page)
      await page.waitForFunction(
        `document.querySelector('#persist').textContent === 'saved to server'`,
      )
      const out = await page.evaluate<string[]>(
        `[document.querySelector('.sent-mark').textContent, (document.querySelector('.q-thread .pending-text') || {}).textContent || '', document.querySelector('#unseen').hidden ? '' : document.querySelector('#unseen').textContent]`,
      )
      await page.close()
      return out
    }
    expect(await mark('answered')).toEqual(['replied', '', '1 not marked seen'])
    expect(await mark('resent')).toEqual(['sent', 'Waiting for a reply', ''])
  } finally {
    await browser.close()
    await server.close()
    rmSync(base, { recursive: true, force: true })
  }
})
