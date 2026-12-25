/**
 * The pages and markdown of every example are byte-identical to the ones rendered before blocks
 * moved to `defineBlock`. To record new hashes after a deliberate change, run
 * `PARLEY_WRITE_PAGES=1 npx vitest run tests/page-identity.test.ts`.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test } from 'vitest'

import { version } from '../src/lib/build-info.ts'
import { compose } from '../src/lib/compose.ts'
import { renderPage } from '../src/lib/shell.ts'
import { pageHashes, withoutVersion } from './page-identity.ts'

const FIXTURE = join(import.meta.dirname, 'fixtures', 'example-pages.json')

test('every example page and markdown is unchanged', () => {
  const now = pageHashes()
  if (process.env.PARLEY_WRITE_PAGES) writeFileSync(FIXTURE, JSON.stringify(now, null, 2) + '\n')
  expect(now).toEqual(JSON.parse(readFileSync(FIXTURE, 'utf8')))
})

test('the hashes leave out the version: the About section and the data digests', () => {
  const page = renderPage(
    compose({ id: 'v', title: 'Version', created: '2026-01-01', blocks: [], questions: [] }),
  )
  expect(withoutVersion(page)).toContain('<dt>Version</dt><dd>VERSION</dd>')
  expect(withoutVersion(page)).toContain('"version":"DIGEST","shell":"DIGEST"')
  expect(withoutVersion(page)).not.toContain(version())
})
