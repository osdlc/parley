/**
 * The published manifest must install from a packed tarball: npm cannot resolve the `workspace:`
 * protocol, so no dependency field may use it. The bundle inlines every dependency, so the
 * package has no runtime `dependencies` at all.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test } from 'vitest'

const pkg = JSON.parse(
  readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8'),
) as Record<string, Record<string, string> | undefined>

test('no peer or optional dependency uses the workspace: protocol', () => {
  for (const field of ['peerDependencies', 'optionalDependencies'])
    for (const [name, range] of Object.entries(pkg[field] ?? {}))
      expect(range, `${field}.${name}`).not.toMatch(/^workspace:/)
})

test('the package has no runtime dependencies', () => {
  expect(pkg.dependencies ?? {}).toEqual({})
})
