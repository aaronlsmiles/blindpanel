# Cold pickup log

A test of this pack: a newcomer who has never seen the kit gets only `docs/handover/` and a fresh clone with no history, and is timed while they set it up, embed the panel in a blank page of their own and make one change from the checklist. Every stall is logged with its time, the pack is fixed, and a new newcomer starts again, until no blocking stall is left.

**Who picked it up.** A fresh AI coding agent (Claude Sonnet 5.5, medium effort), chosen on purpose as a capable mid-level newcomer rather than the strongest model available. It had no conversation history, no access to the author, and nothing outside the clone and its own scratch folder. No person has run this pickup yet. A person would read more slowly; the pack's README estimates about one working day for a first full pass.

**The tasks, the same each round.**
1. Set up and run both test suites as the pack says.
2. Embed the panel in a blank page of its own, with its own study started the way the pack says, served locally; prove with a headless browser script that a session reaches the results and an opt-in submission succeeds.
3. Make checklist change F1 (a question's wording, with the instrument bump) to its own study; show that `verify` passes, the page still completes a session and the kit's unit tests still pass.

**Stall levels.** BLOCKING: the newcomer could not have gone on without leaving the pack or guessing. MINOR: it slowed them, but the pack was enough.

## Round 1 (18 Dec 2026)

Time: 2 min 12 s by the clock of the session that sent it (04:09:27 to 04:11:39 GMT); the agent's own task times were 0.9, 0.8 and 0.3 minutes. Package installs were quick and the browsers were already installed. Result: all three tasks done; unit 48 files and 516 tests, end-to-end 144 passed, matching the pack; `verify` 26 of 26 after the change.

| # | Task | Time lost | What happened | Level | Fix to the pack |
|---|---|---|---|---|---|
| 1 | 2 | about 0.2 min | After `init` and a new `blinding.seed`, `verify` failed `orders differ across sessions` on the three-clip study. The pack said a seed changes every order, not that a seed can fail this check. The newcomer read src/cli/verify.ts and tried another seed. | MINOR | Checklist D8 explains the false alarm (three fixed sample sessions; about 1 seed in 36 with three clips); ARCHITECTURE.md Known gaps n. |
| 2 | 2 | about 0.2 min | Its page lived outside the clone. Checklist C2 said the host server must run "inside a folder where the package is installed" but gave no recipe, so it wrote its own server importing the clone's `dist/server/index.js` by path. | MINOR | Checklist C2a: `npm pack`, install the tarball in your own folder, copy `host/`, build, run (checked by hand from an outside folder before round 2). |
| 3 | 2 | about 0.1 min | The blank page in checklist C6 was a code block inside a list, with no file to copy, so it was typed out by hand. | MINOR | The page is now a file, `docs/handover/blank-page.html`, and C6 points at `e2e/host.spec.ts` as a starting point for a browser script. |

Blocking stalls: none. The fixes went in before round 2.

## Round 2 (18 Dec 2026)

A new fresh agent of the same kind, on a new clone holding the fixed pack. Time: about 2 min 6 s (04:13:31 to 04:15:37 GMT); task times 0.6, 0.6 and 0.3 minutes. Result: all three tasks done, by the pack's own routes this time (C2a's tarball install for its page, the blank-page file, D1 to D8 for its study); unit 48 files and 516 tests, end-to-end 144 passed, `verify` 26 of 26 after the change; the opt-in returned 200 with no console errors, and `reveal.json` was not requested before the end.

| # | Task | Time lost | What happened | Level | Fix to the pack |
|---|---|---|---|---|---|
| 1 | 2 | none | `init` copies a `host/` folder and C2a copies one from the installed package; the pack did not say which to use for your own page. | MINOR | Section D opens with "one path for your own study and your own page". |
| 2 | 3 | none | After the rebuild in F1, the local host still served the old study until restarted; the pack said "redeploy the page and the functions together" but not that the local server reads `study.json` once. | MINOR | F1 step 4 says to restart it, and why. |
| 3 | 2 | none | After `init`, the pack named only the schema path to change; the newcomer guessed `id`, `title` and `blinding.seed`, and re-locked. | MINOR | D1 names what to change and says to lock again. Section D also says its commands run from the repo root, and what they are from your own project. |

Blocking stalls: none, so the pickup stops here. Its three points cost no time and were fixed after the round.

## Summary

| Round | Time | Blocking | Minor | Tasks done |
|---|---|---|---|---|
| 1 | 2 min 12 s | 0 | 3 | 3 of 3 |
| 2 | 2 min 6 s | 0 | 3 (no time lost) | 3 of 3 |

An agent's minutes are not a person's: these times show the pack is complete enough to follow without help, not how long a developer would take. An outside developer's pickup, if one runs, is logged here as "outside pickup".
