/**
 * `@osdlc/parley/server` — the sidecar: the local server that serves a folder of documents as
 * review pages, saves the reviewer's answers beside each document and pushes rewrites to open
 * pages. Node only. Embed it in a tool, or run it beside one, in place of `parley serve`.
 */
export { startServer } from './commands/serve.js';
export type { ServeOptions, Server } from './commands/serve.js';
