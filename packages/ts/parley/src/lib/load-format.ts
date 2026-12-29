/**
 * How the server page shows a number of `/server.json`. The server renders the first view with it,
 * and the page script, which takes it as `loadKit`, shows each refresh with it, so both read the
 * same. No imports: the page script bundles it.
 */

/** How a value is shown: a byte count, a percent, milliseconds, a duration in seconds, the load average, seconds to one decimal, a count or text. */
export type Format = 'bytes' | 'pct' | 'ms' | 'time' | 'load' | 's' | 'n' | 'text'

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB']

function bytes(n: number): string {
  let i = 0
  for (; n >= 1024 && i < UNITS.length - 1; i++) n /= 1024
  return i ? `${n.toFixed(1)} ${UNITS[i]}` : `${n} B`
}

/** `42 s`, `5 min 12 s`, `3 h 4 min`, `2 d 3 h`. */
function time(s: number): string {
  const [d, h, m] = [Math.floor(s / 86400), Math.floor(s / 3600) % 24, Math.floor(s / 60) % 60]
  if (d) return `${d} d ${h} h`
  if (h) return `${h} h ${m} min`
  return m ? `${m} min ${Math.floor(s) % 60} s` : `${Math.floor(s)} s`
}

/** The value at `key` (`process.rss`) of `load`, as `format` shows it; a dash when there is none. */
export function showAt(load: unknown, key: string, format: string): string {
  let v: unknown = load
  for (const k of key.split('.')) v = (v as Record<string, unknown> | null | undefined)?.[k]
  if (v === null || v === undefined) return '–'
  if (format === 'load' && Array.isArray(v)) return v.map((x: number) => x.toFixed(2)).join(' · ')
  if (typeof v !== 'number') return String(v)
  if (format === 'bytes') return bytes(v)
  if (format === 'pct') return `${v.toFixed(1)}%`
  if (format === 'ms') return `${v.toFixed(2)} ms`
  if (format === 'time') return time(v)
  if (format === 's') return v.toFixed(1)
  return String(v)
}
