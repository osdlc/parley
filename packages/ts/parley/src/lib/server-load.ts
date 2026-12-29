/**
 * The server's load, for `/server` and `/server.json`: the process, the machine, the event loop
 * and parley's own counts. Only numbers and versions: no path, user, host name or environment value.
 *
 * CPU use and event loop delay cover the window since the previous sample, which is at least
 * `MIN_WINDOW_MS` long; a read inside it gives the last window's numbers again. The first window
 * starts when the server starts.
 */
import { availableParallelism, freemem, loadavg, totalmem } from 'node:os'
import { monitorEventLoopDelay } from 'node:perf_hooks'

import { BUILD_ID, version } from './build-info.ts'

/** The shortest window the CPU and loop numbers cover. */
const MIN_WINDOW_MS = 1000
/** How often the event loop monitor samples. */
const RESOLUTION_MS = 20

/** What `/server.json` answers. Bytes are bytes, times are in seconds unless named `ms`. */
export interface ServerLoad {
  parley: {
    version: string
    build: string
    /** Documents the server serves from its folder. */
    documents: number
    /** Open `/events` streams: the tabs of one browser share one. */
    pages: number
    /** Writes of an answers file since the server started: page saves and agent changes. */
    saves: number
  }
  process: {
    rss: number
    heapUsed: number
    heapTotal: number
    /** Percent of one core over the window. */
    cpu: number
    uptime: number
    /** `node 22.12.0`, `bun 1.2.0` or `deno 2.1.0`: Bun and Deno give a Node version of their own. */
    runtime: string
  }
  machine: {
    /** The load average over 1, 5 and 15 minutes. */
    load: number[]
    cpus: number
    free: number
    total: number
  }
  /** Event loop delay in ms over the window; null where the runtime does not measure it. */
  loop: { p50: number | null; p99: number | null; max: number | null }
  /** The seconds the CPU and loop numbers cover. */
  window: number
}

/** The counts only the server knows. */
export type ParleyCounts = Pick<ServerLoad['parley'], 'documents' | 'pages' | 'saves'>

export interface LoadMeter {
  read(counts: ParleyCounts): ServerLoad
  /** Stops the event loop monitor. */
  close(): void
}

const { bun, deno, node } = process.versions as Record<string, string | undefined>
const RUNTIME = bun ? `bun ${bun}` : deno ? `deno ${deno}` : `node ${node}`

const round = (n: number, places: number) => Math.round(n * 10 ** places) / 10 ** places

/** Starts measuring: the event loop monitor runs from here until `close()`. */
export function loadMeter(): LoadMeter {
  let loop: ReturnType<typeof monitorEventLoopDelay> | undefined
  try {
    loop = monitorEventLoopDelay({ resolution: RESOLUTION_MS })
    loop.enable()
  } catch {
    loop = undefined
  }
  let mark = { at: performance.now(), cpu: process.cpuUsage() }
  let last: { cpu: number; loop: ServerLoad['loop']; window: number } | undefined
  /** The monitor's own interval in ns when the runtime counts it in each sample, else 0. */
  let own: number | undefined
  /**
   * The delay at percentile `q`, or the longest, in ms. Node counts the monitor's own interval in
   * each sample, and Bun and Deno do not. When the shortest sample of the first window is at least
   * half the interval, it is counted. That is decided once: on a busy server every sample can be
   * that long.
   */
  const delay = (q?: number) => {
    if (!loop || loop.count === 0) return null
    own ??= loop.min >= RESOLUTION_MS * 5e5 ? RESOLUTION_MS * 1e6 : 0
    return round(Math.max(0, (q === undefined ? loop.max : loop.percentile(q)) - own) / 1e6, 2)
  }
  return {
    read(counts) {
      const at = performance.now()
      const ms = at - mark.at
      if (!last || ms >= MIN_WINDOW_MS) {
        const used = process.cpuUsage(mark.cpu)
        // Microseconds of CPU over milliseconds of wall time, as a percent: µs / (ms × 1000) × 100.
        last = {
          cpu: ms > 0 ? round((used.user + used.system) / ms / 10, 1) : 0,
          loop: { p50: delay(50), p99: delay(99), max: delay() },
          window: round(ms / 1000, 1),
        }
        mark = { at, cpu: process.cpuUsage() }
        loop?.reset()
      }
      const mem = process.memoryUsage()
      return {
        parley: { version: version(), build: BUILD_ID, ...counts },
        process: {
          rss: mem.rss,
          heapUsed: mem.heapUsed,
          heapTotal: mem.heapTotal,
          cpu: last.cpu,
          uptime: round(process.uptime(), 1),
          runtime: RUNTIME,
        },
        machine: {
          load: loadavg().map((n) => round(n, 2)),
          cpus: availableParallelism(),
          free: freemem(),
          total: totalmem(),
        },
        loop: last.loop,
        window: last.window,
      }
    },
    close() {
      loop?.disable()
    },
  }
}
