/**
 * Browser tests run the page under its CSP. Playwright's `waitForFunction` with a string runs it
 * through eval, which that CSP blocks; `evaluate` goes through the debugger and is not blocked.
 * `cspSafe` replaces `waitForFunction` on a page with a poll over `evaluate`, for string
 * expressions only. Like `waitForFunction`, it keeps polling across a navigation.
 */
import { setTimeout as sleep } from 'node:timers/promises'

interface Waits {
  evaluate<T>(expr: string): Promise<T>
  waitForFunction(expr: string, arg?: unknown, opts?: { timeout: number }): Promise<unknown>
}

/**
 * Polls `expr` through `evaluate` until it is truthy; throws after `timeout` ms. Keeps polling
 * across a navigation, which destroys the page context mid-poll.
 */
export async function pollEvaluate(
  page: Pick<Waits, 'evaluate'>,
  expr: string,
  timeout = 30_000,
  every = 25,
): Promise<true> {
  const end = Date.now() + timeout
  for (;;) {
    try {
      if (await page.evaluate<boolean>(`!!(${expr})`)) return true
    } catch (e) {
      if (!/context was destroyed|navigat/i.test(String(e))) throw e
    }
    if (Date.now() > end) throw new Error(`timed out waiting for ${expr}`)
    await sleep(every)
  }
}

export function cspSafe<P>(page: P): P {
  const p = page as unknown as Waits
  p.waitForFunction = async (expr, _arg, opts) => pollEvaluate(p, expr, opts?.timeout)
  return page
}
