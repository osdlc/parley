/**
 * Copies the page library and four example documents from the npm package into public/lib/, so the
 * site serves them: lib/page.js (the latest browser build of `@osdlc/parley/page`), lib/version.json
 * and lib/examples/<id>.json, which the try page loads. The package is ../npm/, which each plugin
 * release writes; PARLEY_NPM names another folder with the same layout, such as a local build of
 * packages/parley, for work on the site before a release. `dev` and `build` run it first.
 *
 * Before the first release there is no package: it writes a version.json with no version and no
 * examples, and the try and library pages say the library comes with the first release.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const site = join(import.meta.dirname, '..')
const npm = resolve(site, process.env.PARLEY_NPM ?? '../npm')
const out = join(site, 'public', 'lib')

/** The examples the try page offers, from the package's examples/. */
const EXAMPLES = [
  'process/release-plan',
  'code/review-diff',
  'sql/orders-design-review',
  'numbers/benchmark-comparison',
]

const page = join(npm, 'dist', 'page.js')
rmSync(out, { recursive: true, force: true })
mkdirSync(join(out, 'examples'), { recursive: true })
if (!existsSync(page)) {
  writeFileSync(join(out, 'version.json'), JSON.stringify({ version: null, examples: [] }))
  process.stderr.write(
    `copy-lib: no ${page}, so the site is built without the library. The npm package lands in npm/ with a plugin release; to build the site with it before one, set PARLEY_NPM to a folder with dist/page.js and examples/, such as packages/parley in the source repository after pnpm run build.\n`,
  )
  process.exit(0)
}
const { version } = JSON.parse(readFileSync(join(npm, 'package.json'), 'utf8')) as {
  version: string
}

cpSync(page, join(out, 'page.js'))
const examples = EXAMPLES.map((name) => {
  const doc = JSON.parse(readFileSync(join(npm, 'examples', `${name}.json`), 'utf8')) as {
    id: string
    title: string
  }
  writeFileSync(join(out, 'examples', `${doc.id}.json`), JSON.stringify(doc))
  return { id: doc.id, title: doc.title }
})
writeFileSync(join(out, 'version.json'), JSON.stringify({ version, examples }))
process.stdout.write(
  `copy-lib: page.js ${version} and ${examples.length} examples into public/lib/\n`,
)
