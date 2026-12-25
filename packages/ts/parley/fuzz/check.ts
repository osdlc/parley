/**
 * `check` fuzzer: mutates the example documents (wrong types, prototype-named keys, hostile
 * `toString`, lone surrogates, unsafe paths, duplicated and cross-wired ids, misspelt keys) and
 * holds three things.
 *
 *  - `checkDoc`, `warnDoc` and `checkFile` never throw, on the live object or after a JSON trip.
 *  - A document that passes `checkDoc` renders: page, markdown, and the composed page shell.
 *  - No case hangs: one that takes more than 5 seconds is a failure.
 *
 * The cases run in a worker thread (check-worker.ts), so a hang (a synchronous loop) can be cut
 * off and reported as a failure that fast-check then shrinks. The worker is started again for the
 * next case.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Worker } from 'node:worker_threads'

import * as fc from 'fast-check'

import { NODE_TS } from '../tests/node-ts.ts'
import type { Job } from './check-worker.ts'
import { assertProperty, clip, errMsg, examplesWithExtras, type Fuzzer, show } from './lib.ts'
import { applyOps, opsArb } from './mutations.ts'

/** How long a case may take before it counts as a hang. */
const HANG_MS = 5000

/** A worker that answers one job at a time, and is replaced after a hang or a crash. */
class CaseWorker {
  private worker: Worker | undefined

  constructor(private readonly dir: string) {}

  /** Starts the worker and waits until it has loaded, so start-up time does not count as a hang. */
  private async start(): Promise<Worker> {
    const w = new Worker(fileURLToPath(new URL('./check-worker.ts', import.meta.url)), {
      workerData: { dir: this.dir },
      execArgv: NODE_TS,
    })
    await new Promise<void>((resolve, reject) => {
      w.once('message', () => resolve())
      w.once('error', reject)
    })
    return w
  }

  /** The case's problem text, or undefined when it is clean. */
  async run(job: Job): Promise<string | undefined> {
    const w = (this.worker ??= await this.start())
    return new Promise((resolve) => {
      const end = (result: string | undefined) => {
        clearTimeout(timer)
        w.off('message', onMessage)
        w.off('error', onError)
        resolve(result)
      }
      const drop = () => {
        this.worker = undefined
        void w.terminate()
      }
      const onMessage = (m: { problem: string | undefined }) => end(m.problem)
      const onError = (e: unknown) => {
        drop()
        end(`worker crashed :: ${errMsg(e)}`)
      }
      const timer = setTimeout(() => {
        drop()
        end(`hangs for more than ${HANG_MS / 1000}s :: a loop that never ends`)
      }, HANG_MS)
      w.on('message', onMessage)
      w.on('error', onError)
      w.postMessage(job)
    })
  }

  close(): void {
    void this.worker?.terminate()
  }
}

export const check: Fuzzer = {
  name: 'check',
  about: 'checkDoc, warnDoc, checkFile and the renderers on mutated example documents',
  runs: 6000,
  quickRuns: 100,
  async run({ runs, seed }) {
    const examples = examplesWithExtras()
    const dir = mkdtempSync(join(tmpdir(), 'parley-fuzz-check-'))
    const worker = new CaseWorker(dir)
    try {
      await assertProperty(
        fc.asyncProperty(
          fc.nat(examples.length - 1),
          opsArb(4),
          fc.boolean(),
          async (example, ops, live) => {
            const found = await worker.run({ example, ops, live })
            if (!found) return
            const ex = examples[example]!
            const { doc, trail } = applyOps(ex.doc, ops)
            throw new Error(
              [
                `${found}  (${ex.name}, ${live ? 'live object' : 'after JSON'})`,
                `example: examples/${ex.name} plus the extra blocks in fuzz/lib.ts`,
                ...trail.map((t) => `  ${t}`),
                `document: ${clip(show(doc), 1500)}`,
              ].join('\n'),
            )
          },
        ),
        { runs, seed },
      )
    } finally {
      worker.close()
      rmSync(dir, { recursive: true, force: true })
    }
  },
}
