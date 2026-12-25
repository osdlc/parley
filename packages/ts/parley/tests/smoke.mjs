// Runs the BUILT library and bin under Node, which no other check does: the tests run the TypeScript
// sources, so dist/ is never executed there. A broken bundle passes every other gate and fails on
// the consumer's machine.
//
// It imports the package by name, so `node tests/smoke.mjs` runs against dist/ (a package resolves
// its own name through `exports`), and `package-checks ts` copies it into a clean project that has
// the packed tarball installed and runs it there. It reads only what the tarball ships.
//
// Deliberately not a test-runner suite: it must run with only `dist/` present, since the package
// has no runtime dependencies.

import { strict as assert } from 'node:assert'
// A one-shot synchronous run of the built bin; the TypeScript command seam is not available here.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { checkDoc, main, renderDoc, renderMarkdown } from '@osdlc/parley'
import * as page from '@osdlc/parley/page'
import { createHandler, startServer } from '@osdlc/parley/server'

// The package folder: `dist/index.js` is the entry, so the folder is one up.
const here = dirname(dirname(fileURLToPath(import.meta.resolve('@osdlc/parley')))) + '/'

const doc = JSON.parse(readFileSync(join(here, 'examples/sql/orders-query.json'), 'utf8'))
assert.deepEqual(checkDoc(doc, 'orders-query'), [])
assert.match(renderDoc(doc), /<!doctype html>/)
assert.match(renderMarkdown(doc), /^# /m)

// The page library, built for the browser with stand-ins for node's path and crypto, renders the
// same page and checks the same way as the node library.
assert.equal(page.renderDoc(doc), renderDoc(doc))
assert.deepEqual(page.checkDoc(doc, 'orders-query'), [])
assert.equal(page.renderMarkdown(doc), renderMarkdown(doc))
assert.match(page.renderDoc(doc, undefined, { static: true }), /"static":true/)
assert.doesNotMatch(readFileSync(join(here, 'dist/page.js'), 'utf8'), /["']node:/)

// The sidecar serves a folder of documents and saves answers beside them. It runs in a temp
// folder, with its server record and identity under temp folders too.
const tmp = mkdtempSync(join(tmpdir(), 'parley-smoke-'))
try {
  for (const d of ['docs', 'state', 'config']) mkdirSync(join(tmp, d))
  process.env.XDG_STATE_HOME = join(tmp, 'state')
  process.env.XDG_CONFIG_HOME = join(tmp, 'config')
  writeFileSync(join(tmp, 'docs', 'orders-query.json'), JSON.stringify(doc))
  const server = startServer({ dir: join(tmp, 'docs'), port: 0, root: tmp })
  try {
    const port = await server.ready
    const served = await fetch(`http://127.0.0.1:${port}/d/orders-query`)
    assert.equal(served.status, 200)
    assert.match(await served.text(), /<!doctype html>/)
    const answers = await fetch(`http://127.0.0.1:${port}/a/orders-query`)
    assert.equal(answers.status, 200)
  } finally {
    await server.close()
  }
  // Mounted under a path in a host's own server, it answers there and leaves the rest alone.
  const handler = createHandler({ dir: join(tmp, 'docs'), base: '/parley' })
  const host = createServer((req, res) => {
    if (!handler.handle(req, res)) res.writeHead(404).end('host')
  })
  await new Promise((done) => host.listen(0, '127.0.0.1', done))
  try {
    const at = `http://127.0.0.1:${host.address().port}`
    const mounted = await fetch(`${at}/parley/d/orders-query`)
    assert.equal(mounted.status, 200)
    assert.match(await mounted.text(), /"base":"\/parley"/)
    assert.equal(await (await fetch(`${at}/d/orders-query`)).text(), 'host')
  } finally {
    await handler.close()
    host.close()
  }
} finally {
  rmSync(tmp, { recursive: true, force: true })
}

let out = ''
const io = { stdout: (t) => (out += t), stderr: () => {} }
const code = await main(['check', 'examples/sql/orders-query.json'], {
  io,
  cwd: here,
  env: {},
})
assert.equal(code, 0)
assert.match(out, /orders-query\.json: ok/)

// The bin: its shebang line, the bundle prefix and the `runMain` wiring.
const bin = (...args) =>
  execFileSync(process.execPath, ['dist/parley.js', ...args], { cwd: here, encoding: 'utf8' })
// The version, then the build id the build baked in.
assert.match(
  bin('--version'),
  new RegExp(
    `^${JSON.parse(readFileSync(join(here, 'package.json'), 'utf8')).version.replaceAll('.', '\\.')} \\(build [0-9a-f]{12}\\)\\n$`,
  ),
)
assert.match(bin('check', 'examples/sql/orders-query.json'), /orders-query\.json: ok/)

// The field notes are a file beside the bin, which the tarball must carry.
assert.match(bin('block', 'table'), /The columns, in order/)

// The help topics are files under `docs/guide/` in the tarball.
assert.match(bin('help', 'concepts'), /\S/)
assert.match(bin('help', 'glossary'), /\S/)
assert.doesNotMatch(bin('help', 'answers'), /is not beside this parley/)

console.log('parley smoke: OK')
