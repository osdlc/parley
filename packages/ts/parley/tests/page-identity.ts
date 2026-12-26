/**
 * Every example document and every block's catalogue example, rendered as a page and as markdown,
 * as a hash per output. `page-identity.test.ts` holds them to `fixtures/example-pages.json`, so a
 * change to how blocks are declared cannot change a page. The package version is left out of the
 * hash, so the Version Packages pull request, which bumps it, keeps them: the version in the About
 * section and at the foot of the corner's fold-out, and the page's `version` and `shell` digests in its data, which cover the About section.
 */
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { version, versionLine } from '../src/lib/build-info.ts'
import { compose, type ParleyDoc } from '../src/lib/compose.ts'
import { renderMarkdown } from '../src/lib/markdown.ts'
import { exampleDoc } from '../src/lib/reference-md.ts'
import { BLOCKS } from '../src/blocks/index.ts'
import { renderPage } from '../src/lib/shell.ts'

const ROOT = join(import.meta.dirname, '../examples')
const hash = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 16)

/** `page` with the package version, and the two digests that cover it, replaced by placeholders. */
export const withoutVersion = (page: string): string =>
  page
    .replace(`<dt>Version</dt><dd>${version()}</dd>`, '<dt>Version</dt><dd>VERSION</dd>')
    .replace(`>parley ${versionLine()}<`, '>parley VERSION<')
    .replace(
      /"version":"[0-9a-f]{16}","shell":"[0-9a-f]{16}"/,
      '"version":"DIGEST","shell":"DIGEST"',
    )

/** The page and markdown hashes of every example document and catalogue example. */
export function pageHashes(): Record<string, string> {
  const docs: [string, ParleyDoc][] = readdirSync(ROOT, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => [`examples/${f}`, JSON.parse(readFileSync(join(ROOT, f), 'utf8')) as ParleyDoc])
  for (const [type, block] of Object.values(BLOCKS).map((d) => [d.type, d.example] as const))
    docs.push([`block/${type}`, exampleDoc(block)])
  const out: Record<string, string> = {}
  for (const [name, doc] of docs) {
    out[`${name} page`] = hash(withoutVersion(renderPage(compose(doc))))
    out[`${name} md`] = hash(renderMarkdown(doc))
  }
  return out
}
