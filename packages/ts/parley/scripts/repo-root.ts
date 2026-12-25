/**
 * The repository root, found from inside the package: the nearest folder at or above `from` that
 * holds `pnpm-workspace.yaml`. The package sits at a different depth in each repository it lives
 * in, so nothing here counts `..` segments to reach the root.
 */
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'

export function repoRoot(from: string): string {
  let dir = from
  for (;;) {
    if (existsSync(join(dir, 'pnpm-workspace.yaml'))) return dir
    const up = dirname(dir)
    if (up === dir) throw new Error(`no pnpm-workspace.yaml at or above ${from}`)
    dir = up
  }
}
