# Brief: narrative

Write a parley document with the id `why-we-stream-exports`. Its file name is
`why-we-stream-exports.json`; the prompt says where to save it.

The document is one long `prose` block and nothing else: no other blocks and no questions. It is an
explanation for an engineer joining the team, so they understand why the nightly export job was
replaced. Write about 700 to 900 words, in paragraphs, with a short bullet list where a list helps.

Facts you may use:

- The old job ran at 01:00 each night, read every order changed that day, and wrote one CSV per
  partner to a shared bucket. Partners pulled the files at 06:00.
- The job took 25 minutes in 2023 and 3 hours 10 minutes by mid-2026, as order volume grew from
  40,000 to 900,000 a day. Twice in May 2026 it was still running at 06:00, and two partners pulled
  half-written files.
- A failed run had to be restarted from the beginning; there was no checkpoint.
- The replacement reads the orders change stream and appends each change to a per-partner file
  every five minutes. Each file is written to a temporary name and renamed when complete, so a
  partner never sees a half-written file.
- Partners now see changes within ten minutes instead of the next morning. One partner asked to
  keep a single daily file, so a small job concatenates the day's files at 05:00 for them.
- The cost: the stream consumer runs all day (about 40 dollars a month more), and the on-call
  engineer has one more service to watch. Replays are by offset, so a restart picks up where it
  stopped.
- What did not change: the CSV columns and the bucket layout, so partners changed nothing on their
  side.
