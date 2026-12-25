# Row 5: the cold-reviewer session

The bar: someone new to parley gets the design-review example and five tasks (answer, ask back,
comment on selected words, read a reply, finish). Nobody helps them. Their notes are recorded.

This is a session with a person, not a script. It takes about 20 minutes.

## Who

Someone who has not used parley and has not seen this repository's parley pages. They should know
roughly what a database migration is; they do not need to know this codebase.

## Set up (the facilitator, before the session)

You need two terminals. In the first, from a scratch folder:

```bash
work=$(mktemp -d)
mkdir -p "$work/docs/parley"
cp <path to packages/parley>/examples/sql/orders-design-review.json "$work/docs/parley/"
cd "$work"
<path to packages/parley>/node_modules/.bin/tsx --conditions=bun <path to packages/parley>/scripts/bundle-entry.ts serve
```

Open `http://127.0.0.1:4321/d/orders-design-review` in the reviewer's browser.

In the second terminal, in `$work`, which the reviewer cannot see, run:

```bash
<path to packages/parley>/node_modules/.bin/tsx --conditions=bun <path to packages/parley>/scripts/bundle-entry.ts answers orders-design-review --wait
```

`--wait` exits the first time the reviewer sends anything, a comment or an ask-back. It does not
wait for a second one. You reply to that one thread, and no other.

## During the session

1. Give the reviewer `script.md`, printed or in another window. Read nothing else to them.
2. Do not help, hint or answer questions about the page. If they ask, say "do what you would do
   if no one were here". Note the question.
3. The reviewer's reply (task 4) comes from you. Send it after `--wait` exits, and before they reach
   task 4. `--wait` exits on whatever they send first. In task 2 that is the ranking-ties ask-back;
   in task 3 it is the comment on the first paragraph. Run `parley answers orders-design-review` to
   read it, note the thread id, and pick the reply that fits what they asked:

   | They asked about                       | Reply with                                                                                                                                                                   |
   | --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | Ranking ties at the cut-off (task 2)    | `RANK() gives tied customers the same number and skips the next: 1, 2, 2, 4. DENSE_RANK() gives 1, 2, 2, 3. ROW_NUMBER() with a tie-break always picks one. The report needs one of the three.` |
   | The first paragraph (task 3)            | `Thanks. I will reword that paragraph so it says what the new column changes and what it leaves alone.`                                                                       |
   | The batch size (task 1) or another question | `Batch size is how many rows the backfill copies per step. A smaller batch holds each lock for less time; a larger one finishes sooner.` Adjust it to what they asked.      |
   | Something not on this list              | Write a short, honest reply to what they wrote. Do not explain the page or the product.                                                                                       |

   Send it with:

   ```bash
   <path>/node_modules/.bin/tsx --conditions=bun <path>/scripts/bundle-entry.ts answers orders-design-review --reply <thread id> \
     --text "<the reply>"
   ```

   Do not use a reply that does not fit what they asked. A reply about the wrong thing can confuse
   them in task 4.
4. Note the time each task takes, where they hesitate, and anything they say aloud.

## After

1. Fill in `notes-template.md` (copy it; do not commit names).
2. Put the outcome in the results page, `../alpha-bar-results.json`:
   - in the `bar` grid, the `row-5` cell: `"state": "valid"` when all five tasks were done without
     help, else `"error"` with a `reason`;
   - in the `row-5-notes` block, the `text`: a line with the outcome, then the notes as bullets.
3. Run `parley check tests/acceptance/alpha-bar-results.json`, then commit.
4. Stop the server and remove `$work`.
