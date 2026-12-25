/**
 * `node:path` in the browser build (`scripts/bundle.ts`, `browserNode`): the posix functions the
 * renderer calls, with node's results for the paths a document holds. There is no working
 * directory, so `resolve` resolves against `/`.
 */
export const sep = '/'

export function normalize(p: string): string {
  if (p === '') return '.'
  const abs = p.startsWith('/')
  const out: string[] = []
  for (const part of p.split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..') {
      if (out.length && out[out.length - 1] !== '..') out.pop()
      else if (!abs) out.push('..')
    } else out.push(part)
  }
  let body = out.join('/')
  if (!body && !abs) body = '.'
  if (body && p.endsWith('/')) body += '/'
  return abs ? `/${body}` : body
}

export const join = (...parts: string[]): string => normalize(parts.filter((p) => p).join('/'))

export const isAbsolute = (p: string): boolean => p.startsWith('/')

/** node's algorithm: drop trailing slashes, then everything after the last slash. */
export function dirname(p: string): string {
  if (p === '') return '.'
  const abs = p.startsWith('/')
  let end = -1
  let trailing = true
  for (let i = p.length - 1; i >= 1; i--) {
    if (p[i] === '/') {
      if (!trailing) {
        end = i
        break
      }
    } else trailing = false
  }
  if (end === -1) return abs ? '/' : '.'
  if (abs && end === 1) return '//'
  return p.slice(0, end)
}

export function basename(p: string, ext?: string): string {
  const base = p.replace(/\/+$/, '').split('/').pop() ?? ''
  return ext && base.endsWith(ext) && base !== ext ? base.slice(0, -ext.length) : base
}

export function extname(p: string): string {
  const base = basename(p)
  const i = base.lastIndexOf('.')
  return i <= 0 || base === '..' ? '' : base.slice(i)
}

export function resolve(...parts: string[]): string {
  let out = ''
  for (const p of parts) out = p.startsWith('/') ? p : `${out}/${p}`
  const n = normalize(`/${out}`)
  return n.length > 1 ? n.replace(/\/$/, '') : n
}

export function relative(from: string, to: string): string {
  const a = resolve(from).split('/').filter(Boolean)
  const b = resolve(to).split('/').filter(Boolean)
  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++
  return [...a.slice(i).map(() => '..'), ...b.slice(i)].join('/')
}

export const posix = {
  sep,
  normalize,
  join,
  isAbsolute,
  dirname,
  basename,
  extname,
  resolve,
  relative,
}

export default posix
