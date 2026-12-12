import { type FSWatcher } from 'node:fs';
export interface WatchFolderOptions {
    /** How often to stat the files, in ms. */
    pollMs?: number;
    /** False skips `fs.watch`, leaving only the poll; for tests. */
    fsWatch?: boolean;
    /** Stands in for `fs.watch`; for tests. */
    watch?: (path: string, listener: (event: string, file: string | null) => void) => FSWatcher;
}
/**
 * `fs.watch` on `path`, or undefined when it cannot be watched. An `error` event (Linux reports one
 * when the folder goes away, and a watcher with no listener for it throws) closes the watcher and
 * calls `onError`; the caller's poll carries on.
 */
export declare function safeWatch(path: string, listener: (file: string | null) => void, onError?: () => void, watchFn?: WatchFolderOptions['watch']): {
    close(): void;
} | undefined;
/**
 * Call `onChange` with the name of each file in `dir` that `match` accepts when it is written,
 * created or removed. `fs.watch` reports most changes at once, but macOS FSEvents can deliver an
 * event many seconds late, or report a write made before the watch began; a stat of each matching
 * file every `pollMs` catches what it is late with. Either source can report a change twice, or
 * one that did not change the content, so the caller compares content before acting.
 */
export declare function watchFolder(dir: string, match: (file: string) => boolean, onChange: (file: string) => void, opts?: WatchFolderOptions): {
    close(): void;
};
