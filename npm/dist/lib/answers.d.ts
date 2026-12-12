/**
 * Reading the answers file the way the agent does: what the reviewer sent and is waiting on, a
 * digest of the whole review, and the agent's reply into a thread. Pure; the `answers` command
 * does the file and process work.
 */
import type { ParleyDoc } from './compose.js';
import type { Answers, Message, Question, Who } from './doc.js';
import type { FragmentBox } from './regions.js';
/**
 * Every question in the document, wherever it is placed: the document's own and each question
 * block's. Anything that is not an object is skipped, so a document that fails `check` still reads.
 */
export declare function allQuestions(doc: Pick<ParleyDoc, 'questions' | 'blocks'> | undefined): Question[];
/** A sent thread as the digest lists it. */
export interface PendingThread {
    kind: 'comment' | 'ask' | 'note' | 'reopen' | 'verdict';
    id: string;
    /** The item it is on; for the verdict, the verdict. */
    item: string;
    /** The latest reviewer message: the root, or the last reply. */
    text: string;
    /** Every reviewer message since the agent last wrote, oldest first, when there is more than one. */
    messages?: string[] | undefined;
    /** The names of who wrote those messages, or the latest one, when the server recorded them (lib/who.ts). */
    by?: string[] | undefined;
    quote?: string | undefined;
    /** A box the reviewer drew: fractions of the image, and the image (its item, or its src). */
    region?: (FragmentBox & {
        image: string;
    }) | undefined;
    /** The PNG of the marked region, from the document folder (`x/crops/<doc>/<comment>.png`). */
    crop?: string | undefined;
    /** When the latest reviewer message went to the agent. */
    sent?: string | undefined;
    replied: boolean;
    /** The agent marked the thread seen without replying; it no longer waits. */
    seen?: boolean | undefined;
    /** The agent's last message, which the reviewer's messages answer. */
    replyTo?: string | undefined;
    /** A comment on the whole document: the page's conversation about it, one running thread. */
    whole?: true | undefined;
    /** On the verdict: the blocking questions it was given with no current answer, as stored in `Answers.blocking`. */
    blocking?: string[] | undefined;
}
/**
 * The blocking questions with no current answer now: open, asked back or out of date. Computed from
 * the current state, for the live digest line and `blockingOpen`. The verdict's own list is stored
 * (`Answers.blocking`), not computed here.
 */
export declare const openBlocking: (a: Answers, qs: Question[], revision: number) => string[];
/**
 * The thread's state: what the reviewer last said and sent, every reviewer message since the
 * agent last wrote, the agent's last message, and whether the agent has answered.
 */
export declare function latest(root: {
    text: string;
    sent?: string | undefined;
    who?: Who | undefined;
}, replies?: Message[]): {
    by?: string[];
    messages?: string[];
    text: string;
    sent: string | undefined;
    replied: boolean;
    replyTo: string | undefined;
};
/**
 * Everything the reviewer has sent, oldest first, with whether the agent has answered it.
 * `docRevision` is the document's; past the revision of the agent's reply to a reopen, it settles
 * the reopen (`reopenHolds`).
 */
export declare function sentItems(a: Answers, questions: Question[], docRevision: number): PendingThread[];
/** What a sent item is on, as a next-step hint names it. */
export declare const itemName: (i: PendingThread) => string;
/** One sent item as the agent reads it: where it is, what it quotes, and what the reviewer said. */
export declare function itemLine(i: PendingThread, pad?: string, cropFile?: (crop: string) => string): string;
/**
 * The review in brief: the verdict and the reviewer's finish summary, each question's state, what
 * is waiting for a reply, drafts. "new" marks what arrived after the agent last ran `--mark-read`.
 */
export declare function digest(id: string, a: Answers, qs: Question[], revision: number, cropFile?: (crop: string) => string): string;
/** The sends the agent has not answered: those with no reply and no seen mark. Not the verdict. */
export declare function pendingSends(a: Answers, qs: Question[], revision: number): PendingThread[];
/**
 * How far a review is, the one rule the index and `status` share: the verdict (an unknown one
 * reads as `reviewing`, since a hand-written answers file may hold any) and how many of the
 * questions are answered.
 */
export declare function reviewProgress(a: Answers, qs: Question[], revision: number): {
    verdict: "reviewing" | "changes-requested" | "approved";
    questions: number;
    answered: number;
};
/** The ids of comment and question threads the reviewer has marked seen and not written past. */
export declare function seenByReviewer(a: Answers): string[];
/** The comment or question answer with id `target`, whose thread a reply goes in. */
export declare function replyThread(a: Answers, target: string): {
    replies?: Message[];
} | undefined;
/** Append the agent's message to a comment's or a question's thread. False when no such id. */
export declare function addReply(a: Answers, target: string, reply: Message): boolean;
