// Copied from @osdlc/cli-tool by scripts/bundle.ts.
export interface CliIo {
    stdout(text: string): void;
    stderr(text: string): void;
}

export interface CliContext {
    io: CliIo;
    cwd: string;
    env: Record<string, string | undefined>;
    /**
     * What the streams are connected to. Absent means none is a terminal, which
     * is the safe reading: no color, no prompt, help wrapped at 80 columns.
     */
    terminal?: Terminal;
    /**
     * Aborted to stop the run, such as a long-running server command. Absent
     * means nothing stops it but the process ending.
     */
    signal?: AbortSignal;
}

export interface Terminal {
    stdin: boolean;
    stdout: boolean;
    stderr: boolean;
    /** The width of stdout in columns, when it is a terminal. */
    columns?: number;
}
