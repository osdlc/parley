/**
 * `@osdlc/parley/server` — the sidecar: the local server that serves a folder of documents as
 * review pages, saves the reviewer's answers beside each document and pushes rewrites to open
 * pages. Node only. Run it on its own port (`startServer`), or mount its routes under a path in
 * a host's own HTTP server (`createHandler`), in place of `parley serve`.
 */
export { createHandler, startServer } from './commands/serve.ts'
export type { Handler, HandlerOptions, ServeOptions, Server } from './commands/serve.ts'
