/**
 * Web links into a repository host: a file's lines at a commit, a line of a pull request's diff, a
 * pull request's files, a comparison. Every such link is built by `sourceUrl`, so another host is
 * one more branch there. GitHub is the only host today; any other remote gives no link.
 */
import { createHash } from 'node:crypto'

import { encodePath } from './prose-kit.ts'

/** What a link points at. `line` and `end` are 1-based; `side` is the side of a diff. */
export type UrlTarget =
  | { kind: 'blob'; ref: string; path: string; line?: number | undefined; end?: number | undefined }
  | { kind: 'pr-line'; pr: number; path: string; side: 'new' | 'old'; line: number }
  | { kind: 'pr'; pr: number }
  | { kind: 'compare'; base: string; head: string }

/** A commit sha or a ref name such as `main`, `v1.2` or `feature/x`, safe in a URL path. */
export const isRef = (s: unknown): s is string =>
  typeof s === 'string' &&
  /^[A-Za-z0-9._][A-Za-z0-9._/-]{0,199}$/.test(s) &&
  !/\.\.|\/\/|\/$|\.lock$/.test(s)

const GITHUB = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+?(?:\.git)?\/?$/

/** Whether `sourceUrl` can link into the repository at `remote`. */
const linkable = (remote: string | undefined): boolean => !!remote && GITHUB.test(remote)

/** The link to `target` in the repository at `remote`, or undefined for a host it cannot link. */
export function sourceUrl(remote: string | undefined, target: UrlTarget): string | undefined {
  if (!linkable(remote)) return undefined
  const base = remote!.replace(/\/$/, '').replace(/\.git$/, '')
  switch (target.kind) {
    case 'blob': {
      const { line, end } = target
      const hash = line ? `#L${line}${end && end !== line ? `-L${end}` : ''}` : ''
      return `${base}/blob/${encodePath(target.ref)}/${encodePath(target.path)}${hash}`
    }
    case 'pr-line': {
      // GitHub names a file's diff by the sha256 of its path; R is the new side, L the old.
      const file = createHash('sha256').update(target.path).digest('hex')
      return `${base}/pull/${target.pr}/files#diff-${file}${target.side === 'new' ? 'R' : 'L'}${target.line}`
    }
    case 'pr':
      return `${base}/pull/${target.pr}/files`
    case 'compare':
      return `${base}/compare/${encodePath(target.base)}...${encodePath(target.head)}`
  }
}
