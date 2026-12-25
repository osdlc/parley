/**
 * The `check` fuzzer's worker thread. It evaluates one mutated document per message and answers
 * with the first way the document breaks the contract, so the main thread can cut the worker
 * off when a case never returns. See check.ts.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parentPort, workerData } from 'node:worker_threads'

import { checkFile } from '../src/commands/check.ts'
import { checkDoc, compose, renderDoc, warnDoc } from '../src/lib/compose.ts'
import { renderMarkdown } from '../src/lib/markdown.ts'
import { renderPage } from '../src/lib/shell.ts'
import { errMsg, examplesWithExtras } from './lib.ts'
import { applyOps, type Op } from './mutations.ts'

export interface Job {
  example: number
  ops: Op[]
  /** Check the mutated object itself; otherwise the object after a JSON round trip. */
  live: boolean
}

/** The first way the document breaks the contract, or undefined. */
function problem(d: any, jd: any, stem: string, live: boolean, dir: string): string | undefined {
  const input = live ? d : jd
  let errors: string[]
  try {
    errors = checkDoc(input, stem)
    warnDoc(input)
  } catch (e) {
    return `checkDoc threw :: ${errMsg(e)}`
  }
  try {
    writeFileSync(join(dir, `${stem}.json`), JSON.stringify(jd))
    const r = checkFile(join(dir, `${stem}.json`))
    if (!live && errors.length && !r.errors.length)
      return `checkFile accepts what checkDoc rejects :: ${errors.length} errors vs none`
  } catch (e) {
    return `checkFile threw :: ${errMsg(e)}`
  }
  if (errors.length) return undefined
  try {
    const copy = JSON.parse(JSON.stringify(jd))
    renderDoc(copy)
    renderMarkdown(copy)
    renderPage(compose(copy, [{ href: '/x', label: 'x' }], { storybook: 'http://localhost:6006' }))
  } catch (e) {
    return `a document that passes check does not render :: ${errMsg(e)}`
  }
  return undefined
}

if (parentPort) {
  const dir = (workerData as { dir: string }).dir
  mkdirSync(join(dir, 'x'), { recursive: true })
  writeFileSync(join(dir, 'x', 'a.png'), '')
  const examples = examplesWithExtras()
  parentPort.on('message', (job: Job) => {
    const ex = examples[job.example]!
    const d = applyOps(ex.doc, job.ops).doc
    let jd: any
    try {
      jd = JSON.parse(JSON.stringify(d))
    } catch {
      parentPort!.postMessage({ problem: undefined })
      return
    }
    parentPort!.postMessage({ problem: problem(d, jd, String(ex.doc.id), job.live, dir) })
  })
  parentPort.postMessage({ ready: true })
}
