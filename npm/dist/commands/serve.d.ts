import { type Server as HttpServer } from 'node:http';
import type { CliContext } from '../cli-context.js';
import { type Nested } from '../lib/index-page.js';
import { type Program } from '../lib/build-info.js';
import { type WatchFolderOptions } from '../lib/watch.js';
export declare const DEFAULT_PORT = 4321;
export declare const configStart: (argv: readonly string[], cwd: string) => string | undefined;
/** Whether `host` only takes connections from this machine; any other bind needs the link token. */
export declare function isLoopback(host: string): boolean;
export interface ServeOptions {
    /** The folder of documents. */
    dir: string;
    port?: number;
    host?: string;
    /** The project whose files pages link to; defaults to the git checkout holding `dir`. */
    root?: string | undefined;
    /** Replaces each document's `storybook` for stories that name none of their own. */
    storybook?: string | undefined;
    /** How the folder is watched; for tests. */
    watch?: WatchFolderOptions | undefined;
    /** The clock that stamps answers; for tests. */
    now?: (() => Date) | undefined;
    /**
     * The token every request must carry. Defaults to a random one when `host` is not loopback, and
     * to none on loopback.
     */
    token?: string | undefined;
    /** Ops kept per document log; for tests. */
    logKeep?: number | undefined;
    /** The program file this server runs, for About and the stale-server check; for tests. */
    program?: Program | undefined;
    /** A markdown file in `dir` served as a document too, under the id `mdDocId` gives its name. */
    file?: string | undefined;
}
export interface Server {
    server: HttpServer;
    dir: string;
    root: string;
    /** Whether `root` is a git checkout, so project files are served. */
    listed: boolean;
    /** The token each request must carry, or undefined when none is needed. */
    token: string | undefined;
    /** The network listener the page turned on, or undefined while it is off. */
    readonly lan: {
        port: number;
        token: string;
    } | undefined;
    /** Resolves once the server is listening, with the port it bound. */
    ready: Promise<number>;
    close(): Promise<void>;
}
/** Start the server. The caller waits on `ready` and closes it when done. */
export declare function startServer(opts: ServeOptions): Server;
/**
 * The CSP for a `/f/` file page: its own script, by hash, from probe renders of a rendered
 * markdown file and of numbered source (the script differs between the two).
 */
export declare function fileCsp(): string;
/**
 * The CSP for a rendered page. Only the inline scripts the page shell itself writes may run: their
 * sha256 hashes come from rendering an empty document, so a script injected by a document or a
 * answers file has no matching hash and is blocked, as is an inline event handler or a `javascript:` URL.
 * pdf.js may load from the one CDN URL the viewer uses (`PDFJS_LIB`), its worker from a blob.
 * `'wasm-unsafe-eval'` lets the worker compile its JPEG 2000 decoder; JavaScript eval stays blocked.
 * Styles, images, frames (Storybook) and fetches are not restricted.
 */
export declare function pageCsp(storybook?: string): string;
/** The link to give the reviewer: an IPv6 host in brackets, and the token when one is needed. */
export declare function servedLink(host: string, port: number, token?: string, path?: string): string;
/** Prints where the server listens and how to listen for sends; runs until the server closes. */
export declare function main(argv: readonly string[], ctx: CliContext): Promise<number>;
/**
 * Whether the file at `path` is a parley document: a plain object with a `blocks` array. Other
 * JSON (package.json, tsconfig.json) is not. A file without a `"blocks"` key is rejected before
 * it is parsed. A file that does not parse yet still counts when it has a `"blocks"` key: a
 * document being written is listed and reloads when done. That is a guess: a JSONC file with a
 * `"blocks"` key would be listed as unreadable.
 */
export declare function isDocPath(path: string): boolean;
/**
 * Documents in subfolders, for an empty index (`serve` lists one folder). An unreadable folder is
 * skipped; `atLeast` is set when a folder at the depth cap has
 * subfolders left unread. `names` are the three folders with most documents, relative to `dir`.
 */
export declare function nestedDocs(dir: string): Nested;
