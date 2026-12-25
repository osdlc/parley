/**
 * Runs a TypeScript file on node the way the tests load the source: tsx's loader.
 * `node(...NODE_TS, file, ...args)`.
 */
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'

export const NODE_TS = [
  '--import',
  pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href,
]
