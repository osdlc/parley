export declare const BUILD_ID: string;
/** The build date, or '' from source. */
export declare const BUILT: string;
/** The package version: baked into the bundle, else read from package.json beside the source. */
export declare function version(): string;
/** `0.1.0 (build 1a2b3c4d5e6f)`, as `parley --version` prints it. */
export declare function versionLine(): string;
/** The program file a server runs, its mtime when the server started, and the build it holds. */
export interface Program {
    file: string;
    at: number;
    build: string;
}
/** The program file this process started from, or undefined when it cannot be read. */
export declare function startedProgram(): Program | undefined;
/**
 * A check of whether the file on disk now holds another build than the one running. The file is
 * read only after it is rewritten, once per rewrite; one that still holds the running build id is
 * the same build. A run from source is never stale.
 */
export declare function staleCheck(p: Program): () => boolean;
