/**
 * Row 9, installable, with a README that shows a document. `npm pack` builds and packs the
 * package; in an empty temp folder `npm install <tarball>` installs it; the installed `parley`
 * prints its version, checks the README's first document and serves it.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { spawnRunnerAsync } from '@osdlc/command-seam'

import { packedEntry } from '../../scripts/npm-pack.ts'
import { PKG, type RowResult, SEE_OUTPUT, serveChild, timed } from './lib.ts'

const npm = spawnRunnerAsync('npm')

/** The JSON under "## Your first document" in the README. */
export function readmeDoc(): { id: string; title: string; json: string } {
  const readme = readFileSync(join(PKG, 'README.md'), 'utf8')
  const json = /```json\n([\s\S]*?)\n```/.exec(
    readme.slice(readme.indexOf('## Your first document')),
  )?.[1]
  if (!json) throw new Error('README has no JSON under "## Your first document"')
  const doc = JSON.parse(json) as { id: string; title: string }
  return { id: doc.id, title: doc.title, json }
}

export async function run(): Promise<RowResult> {
  const tmp = mkdtempSync(join(tmpdir(), 'parley-acceptance-install-'))
  const steps: string[] = []
  const fail = (why: string, extra = ''): RowResult => ({
    row: '9',
    title: 'Installable, with a README that shows a document',
    status: 'fail',
    summary: why,
    details: [...steps, ...(extra ? [SEE_OUTPUT] : [])],
    output: extra ? [extra.slice(-2000)] : [],
    seconds: 0,
  })
  try {
    const [result, seconds] = await timed(async (): Promise<RowResult> => {
      const version = (
        JSON.parse(readFileSync(join(PKG, 'package.json'), 'utf8')) as { version: string }
      ).version
      const pack = await npm.run(['pack', '--json', '--pack-destination', tmp], {
        cwd: PKG,
        timeoutMs: 300_000,
      })
      if (pack.exitCode !== 0) return fail('npm pack failed', pack.stderr)
      const packed = packedEntry(pack.stdout)
      steps.push(`npm pack: ${packed.filename}.`)

      const app = join(tmp, 'empty')
      mkdirSync(app)
      const install = await npm.run(
        ['install', '--no-audit', '--no-fund', join(tmp, packed.filename)],
        { cwd: app, timeoutMs: 300_000 },
      )
      if (install.exitCode !== 0) return fail('npm install of the tarball failed', install.stderr)
      steps.push('npm install <tarball> in an empty folder: ok.')

      const bin = join(app, 'node_modules/.bin/parley')
      const parley = spawnRunnerAsync(bin)
      const v = await parley.run(['--version'], { cwd: app })
      if (v.exitCode !== 0 || !v.stdout.startsWith(`${version} (build `))
        return fail(
          `parley --version printed ${JSON.stringify(v.stdout.trim())}, not ${version}`,
          v.stderr,
        )
      steps.push(`parley --version: ${version}.`)

      const doc = readmeDoc()
      mkdirSync(join(app, 'docs/parley'), { recursive: true })
      writeFileSync(join(app, `docs/parley/${doc.id}.json`), doc.json)
      const check = await parley.run(['check', `docs/parley/${doc.id}.json`], { cwd: app })
      if (check.exitCode !== 0)
        return fail('parley check failed on the README document', check.stdout + check.stderr)
      steps.push(`parley check docs/parley/${doc.id}.json: ${check.stdout.trim()}`)

      const server = await serveChild(bin, [], 'docs/parley', app)
      const page = await fetch(`http://127.0.0.1:${server.port}/d/${doc.id}`)
      const html = await page.text()
      await server.stop()
      if (page.status !== 200 || !html.includes('<!doctype html>') || !html.includes(doc.title))
        return fail(`GET /d/${doc.id} gave ${page.status} without the document's title`)
      steps.push(`parley serve: GET /d/${doc.id} is 200 and shows "${doc.title}".`)
      return {
        row: '9',
        title: 'Installable, with a README that shows a document',
        status: 'pass',
        summary: `Installed from the packed tarball; --version, check and serve of the README document all worked.`,
        details: steps,
        seconds: 0,
      }
    })
    return { ...result, seconds }
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}
