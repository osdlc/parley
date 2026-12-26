/**
 * Size budget: print the size of the skill bundle (`parley.mjs`, built into build/skill/parley/ by
 * `pnpm run bundle`), of the largest rendered example page and of the browser page library
 * (`dist/page.js`, when `pnpm run build` has built it), and exit 1 when one is over its limit. It keeps the deploy small as blocks and libraries are added. The change against a base
 * branch, gzip sizes and render time come from `gate.ts` (`pnpm run gate`).
 *
 * Code a page loads from a CDN at run time (pdf.js today) is not counted.
 *
 *   pnpm run size
 *   pnpm run size --bundle-limit <bytes> --page-limit <bytes>   # override (tests)
 *   pnpm run size --page-lib-limit <bytes>                       # override page.js's
 *   pnpm run size --json                                         # the rows as JSON
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { renderDoc, type ParleyDoc } from '../src/lib/compose.ts'

/** The limits, in bytes. The only place they are set. */
// The owner raised this from 600 KB on 2026-10-21 to fit the remaining phase 5 and 6 blocks.
// Raised to 644 KB for the answers-file JSON Schema, about 3 KB of the bundle. Owner to confirm.
// Raised to 660 KB for the page's Share on network sheet and listener, about 3 KB. Owner, 2026-10-30:
// size is not a constraint during alpha.
// Raised to 670 KB for repo extension blocks and `parley trust` (experimental), about 10 KB.
// Raised to 676 KB for the memory store and `parley store` (experimental), about 5 KB. Owner to
// confirm.
// Raised to 684 KB for the checklist board and states readers set on the page, about 9.4 KB.
// Owner, 2026-11-06: raised to 768 KB, about 85 KB of headroom, so each feature in alpha does not
// need its own raise.
// Raised to 832 KB, 2026-12-26, for an item's detail in a callout at its place in the drawing and
// the modes of the side panels, about 14 KB, with about 63 KB of headroom.
const BUNDLE_LIMIT = 832 * 1024
// Owner, 2026-11-21: raised to 400 KB for the finding block and reviewer keep choices; per-document
// block code (load only the blocks a page uses) is a later experiment.
// Owner, 2026-12-26: raised to 448 KB. The canvas layout brought the largest page to 396 KB, and the
// contents tree (#36) and the first-time tour (#39) are next.
const PAGE_LIMIT = 448 * 1024
// The page library for the browser (`dist/page.js`): the renderer, the blocks and the page's own
// script and styles, about 456 KB when it was added.
// Raised from 512 KB to 576 KB, 2026-12-26, for the same callout and panel modes.
const PAGE_LIB_LIMIT = 576 * 1024

const PKG = join(dirname(fileURLToPath(import.meta.url)), '..')
const BUNDLE_REL = 'build/skill/parley/parley.mjs'
const PAGE_LIB_REL = 'dist/page.js'

function limitArg(flag: string, fallback: number): number {
  const i = process.argv.indexOf(flag)
  if (i < 0) return fallback
  const n = Number(process.argv[i + 1])
  if (!Number.isInteger(n) || n < 0) {
    process.stderr.write(`${flag} needs a byte count\n`)
    process.exit(2)
  }
  return n
}

const bundleLimit = limitArg('--bundle-limit', BUNDLE_LIMIT)
const pageLimit = limitArg('--page-limit', PAGE_LIMIT)
const pageLibLimit = limitArg('--page-lib-limit', PAGE_LIB_LIMIT)
const json = process.argv.includes('--json')

/** The largest rendered example page. */
function largestPage(): { file: string; size: number } {
  const root = join(PKG, 'examples')
  const page = readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.json'))
    .map((file) => {
      const doc = JSON.parse(readFileSync(join(root, file), 'utf8')) as ParleyDoc
      return { file: `examples/${file}`, size: Buffer.byteLength(renderDoc(doc)) }
    })
    .sort((a, b) => b.size - a.size)[0]
  if (!page) throw new Error('no examples found to render')
  return page
}

function main(): number {
  const largest = largestPage()
  const rows = [
    { name: 'parley.mjs', size: statSync(join(PKG, BUNDLE_REL)).size, limit: bundleLimit },
    { name: `largest page ${largest.file}`, size: largest.size, limit: pageLimit },
  ]
  // Built by `pnpm run build`, which moon's `size` task runs first.
  const lib = join(PKG, PAGE_LIB_REL)
  if (existsSync(lib)) rows.push({ name: 'page.js', size: statSync(lib).size, limit: pageLibLimit })
  else if (!json)
    process.stdout.write(`${PAGE_LIB_REL} is not built: run pnpm run build to count it\n`)

  const kb = (n: number) => (n / 1024).toFixed(1)
  if (json) process.stdout.write(`${JSON.stringify({ rows })}\n`)
  else {
    for (const r of rows) {
      const headroom = r.limit - r.size
      process.stdout.write(
        `${r.name}: ${kb(r.size)} KB (${r.size} bytes) of ${kb(r.limit)} KB limit (${headroom >= 0 ? `${kb(headroom)} KB headroom` : `${kb(-headroom)} KB OVER`})\n`,
      )
    }
    process.stdout.write('Not counted: code the page loads from a CDN at run time (pdf.js).\n')
  }

  const over = rows.filter((r) => r.size > r.limit)
  for (const r of over) process.stderr.write(`size budget exceeded: ${r.name}\n`)
  return over.length ? 1 : 0
}

try {
  process.exit(main())
} catch (e) {
  process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`)
  process.exit(2)
}
