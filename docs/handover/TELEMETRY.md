# Telemetry: what the kit counts, and what it does not

blindpanel has no analytics. Its only telemetry is the submission a visitor chooses to send after finishing, and the tally built from those submissions. This page says exactly what each holds, what is left out and why, and how to add a measure without breaking the privacy promise in README.md ("Privacy").

Line numbers are as of version 0.6.0 (`package.json`).

## 1. When anything is sent

Nothing is sent while a visitor rates. At the end, the results page shows "Add my ratings to the public tally" (src/ui/results.ts:258). Only a press on that button posts the submission (src/ui/results.ts:260-265; src/ui/app.ts:40). "Your results are computed in your browser whether or not you opt in" (README.md, "Privacy").

The page's other requests are `study.json`, the media, `reveal.json` after the last clip, and the tally (src/ui/app.ts:16, :27, :49). `verify` fails a build that links outside `media.origins` (src/cli/verify.ts:196), so no third-party script can ship by accident.

Progress is saved on the visitor's own device in `localStorage`, under `blindpanel:<study id>:<instrument>`, so a reload resumes (src/ui/session.ts:85; src/ui/storage.ts:1-2). It is not sent anywhere on its own.

## 2. What a submission contains

Built by `buildSubmission` (src/core/payload.ts:18-35) and re-checked by `validateSubmission` on the server (src/core/payload.ts:66-115).

| Field | What it is | Bounds (src/core/payload.ts) |
|---|---|---|
| `format` | always `blindpanel/1` | must match, :70 |
| `study` | the study id | must match, :71 |
| `instrument` | the wording version | must be current, :72 |
| `session` | a random v4 UUID made in the browser | v4 shape, :73 |
| `order.baseline`, `order.clips` | the codes in the order shown | must equal the order derived from `session`, whole blocks only, :77-86 |
| `answers.baseline`, `answers.clips` | per code, per question, an integer 1…max | exactly the ordered codes and the study's questions, :48-64 |
| `delivery.autoplay` | whether clips autoplayed | boolean, :99 |
| `delivery.keyboard` | whether shortcut keys were used outside practice | boolean, :99 |
| `delivery.duration_s` | time on rated screens, rounded to 10 s | integer 0 to 86,400, :31, :100 |
| `delivery.ui` | the kit version, `blindpanel@0.6.0` | short version string, :6, :101 |
| `marks.clips` (0.7.0) | per code, the ids of the marks ticked; left out when nothing was ticked | only codes in the order, only the study's declared mark ids; refused when the study has no marks (`marksFor` in src/core/payload.ts) |

Notes, all from the code:
- The validator rebuilds the object from these fields only, "so unknown fields never reach a store" (src/core/payload.ts:66; tests/payload.test.ts:37).
- `autoplay` is true only when the study enables autoplay and the visitor's browser does not ask for reduced motion (src/ui/session.ts:88). In a study with autoplay on, it therefore also tells you whether reduced motion was requested.
- Practice changes no submitted field: not the answers, not `duration_s`, not `keyboard` (src/ui/session.ts:147, :419; LOG.md, 2026-11-30, "Practice leaked one bit"; tests/review-fixes.test.ts:22; tests/practice.test.ts:229).
- The server's own checks run before validation: method, an allowed `Origin`, JSON content type, and a 16 KB body cap (src/server/handlers.ts:22-38).

## 3. What the database keeps

One row per submission in `blindpanel.submissions` (sql/schema.sql:14-26):

| Column | Source |
|---|---|
| `id` | an identity number, set by the database |
| `study`, `instrument`, `session` | from the submission |
| `item_order` | `order` (under 4 KB) |
| `answers` | `answers` (under 8 KB) |
| `delivery` | `delivery` (under 1 KB) |
| `marks` (0.7.0) | `marks`, `{}` when nothing was ticked (under 4 KB; sql/schema.sql) |
| `flags` | `straightline` and/or `too_fast`, set by the server (src/server/flags.ts) |
| `received_day` | the date, set by the trigger; the client's value is overwritten (sql/schema.sql:53) |

`unique (study, session)` makes a second send of the same session a 409 (sql/schema.sql:25; src/server/handlers.ts:47). Rows are never updated or deleted by the server's role (sql/schema.sql:31, :138). The memory and file stores keep the same `Row` shape (src/server/stores/types.ts:3-13).

## 4. What tally() returns

`blindpanel.tally(p_study, p_min_n)` in SQL (sql/schema.sql:75-121) and `tallyRows()` in TypeScript (src/server/stores/tally.ts) return the same thing, and tests/sql.test.ts:97 and :119 check that they agree.

```json
{ "study": "<id>", "n_sessions": 12,
  "items": { "<code>": { "<question>": { "n": 7, "counts": [0, 1, 3, 2, 1] } } } }
```

- Only unflagged rows of that study count (sql/schema.sql:83; src/server/stores/tally.ts:6).
- `counts[i]` is how many chose option i + 1. It has five entries, or more when a choice option above five was chosen (src/server/stores/types.ts:17-21).
- **Minimum-n suppression.** A cell with fewer than `p_min_n` answers is left out, and an item with no cells left is dropped (sql/schema.sql:105; src/server/stores/tally.ts:21-24). The handler passes the study's `modes.public.min_crowd_n`, default 5 (src/server/handlers.ts:62; docs/config.md, "Top level"). The page then says "Clips appear once 5 visitors have rated them" (src/ui/results.ts:315). Pinned by tests/tally.test.ts:25 and tests/server.test.ts:73. Why 5: the reason is not recorded.
- `n_sessions` is the count of unflagged sessions, and it is not suppressed (sql/schema.sql:119; src/server/stores/tally.ts:25).
- Items are keyed by opaque code, so the tally names no model (e2e/synthetic.spec.ts:129).

`GET /api/tally` serves it with `cache-control: public, s-maxage=300, stale-while-revalidate=3600` (src/server/handlers.ts:63), and 404 when `modes.public.tally` is false (:60).

## 5. The caps

A trigger refuses inserts past 500 a day or 20,000 in total, counted over every study in the database (sql/schema.sql:33-69; src/server/stores/types.ts:35-40). The page then says "The tally isn't taking more ratings today. Your results here are unaffected" (src/ui/results.ts:274). The caps exist "against slow-burn spam, with no personal data to rate-limit on" (sql/schema.sql:33). Change them in `blindpanel.settings` (docs/deploy.md:11).

## 6. The keep-warm call

`GET /api/keepwarm` with `Authorization: Bearer <secret>` runs one tally query with a minimum of 1,000,000, so every cell is suppressed, and answers `{ ok: true }` (src/server/handlers.ts:71-82). It returns no data. It is meant for a daily cron, and it "stops a free Supabase project from pausing after a week of inactivity" (docs/deploy.md:24). Without a configured secret it answers 500; with a wrong one, 401 (tests/server.test.ts:113).

## 7. What `blindpanel export` and `blindpanel report` give

Both read rows through the file or Supabase store (src/cli/data.ts:13-23; src/cli/main.ts:21-23).

**`export <study.yaml> --out dir`** (src/cli/data.ts:37-68):
- one `ratings-V0001.json` per row, in the reference panel's shape: `rater` (`V0001`, `V0002`… in row order), `instrument`, `ratings` (clips by their `ref`, in the order seen), `baseline`, `flags`;
- `ratings.csv` with columns `visitor, instrument, part, position, item, question, score, flags, option`.

It exports every row, flagged or not, from every instrument. It does not export the session UUID ("Session UUIDs are never exported", src/cli/data.ts:41; tests/cli.test.ts:137), nor `delivery` or `received_day`. To read those, query the table as the server's role.

**`report <study.yaml>`** (src/cli/data.ts:70-103) prints the number of submissions, how many are unflagged on the current instrument, and per clip question: the crowd's α (ordinal, or nominal for choice questions), the panel's α, the crowd mean against the panel mean as Spearman ρ, and each metric's ρ against the crowd beside the published one. Repeats are left out (src/cli/data.ts:73).

## 8. What is not counted, and why

| Not collected | Reason in the record |
|---|---|
| IP address | Part of the "nothing personal" promise (README.md, "Privacy"; sql/schema.sql:8-10). The caps are the accepted cost: there is "no personal data to rate-limit on" (sql/schema.sql:33). The repo does not discuss request logs kept by a hosting platform; they are outside the kit's code. |
| User agent, browser details | Same promise (README.md, "Privacy"; the default privacy text in src/core/schema.ts:89-91). A `userAgent` field sent anyway is dropped (tests/payload.test.ts:37). |
| Cookies | Same promise (README.md, "Privacy"). The page sets none; progress uses `localStorage` on the device only (src/ui/storage.ts). |
| Time of day | "The database keeps the day a submission arrived, never the time" (README.md, "Privacy"). The payload carries "No timestamps" (src/core/payload.ts:18). A finer reason is not recorded. |
| Exact duration | Rounded to 10 s (src/core/payload.ts:31). Why 10 s: not recorded. |
| Names, accounts, free text | No names or accounts (README.md, "Privacy"); "No ... free text" (src/core/payload.ts:18). A finer reason is not recorded. |
| Page views, visits, referrers | There are no analytics and no third-party scripts (README.md, "How a study works", step 3; src/cli/verify.ts:196). The reason is not recorded. |
| Drop-outs before opt-in | Nothing leaves the browser before the opt-in button (src/ui/results.ts:256-265). The record states this as the design; it gives no reason for not counting abandoned sessions. |
| Visitors who decline to opt in | Same as above. |
| Whether the visitor had seen the clips before | Not collected; the kit has no "seen these already?" flag, and a study that needs one asks it as a question (docs/blinding.md:20). |
| Practice answers | "Practice answers are kept in memory only", never submitted (docs/config.md, "Practice"). Their keyboard use leaked a bit once and was fixed (LOG.md, 2026-11-30). |
| Platform participant ids (hosted studies) | A host must keep them off the page, out of the URL and out of the store (docs/hosted.md:19). |

## 9. How to read the tally

- **Self-selected visitors.** "People choose to rate, so the crowd tally is a curiosity, not a study result" (README.md, "Limitations"). The page says the same under the tally (src/ui/results.ts:316).
- **Small numbers.** A cell appears only from `min_crowd_n` answers. Even then, "With 8 clips, one answer moves ρ by about 0.1" (README.md, "Limitations").
- **Flags.** `straightline` and `too_fast` rows are stored but not counted (src/server/flags.ts:6). Compare `n_sessions` with `report`'s "submissions" line to see how many were left out.
- **Instruments.** `tally()` filters by study and flags, not by instrument (sql/schema.sql:81-84). After an instrument bump it mixes old and new wording. `report` counts the current instrument only (src/cli/data.ts:72).
- **The edge cache.** The tally is cached for 5 minutes (`s-maxage=300`) and may be served stale for up to an hour while it refreshes (`stale-while-revalidate=3600`, src/server/handlers.ts:63). Right after a visitor's own opt-in, the results call `loadTally({ fresh: true })` once (src/ui/results.ts:271). The standalone page then adds a random `?fresh=` key to read past the cache (src/ui/app.ts:49). A host that mounts `mountResults` must do the same, "or the count leaves out the visitor who just added theirs" (docs/deploy.md:35; CHANGELOG.md, 0.1.0).

## 10. Adding a measure without breaking the promise

The promise is README.md, "Privacy": what opting in sends is listed, and "Nothing else is stored". Any new measure changes that list, so the README and the in-page text must change with it.

**Ground rules, from the existing design.**
- Sent only on opt-in, inside the submission. No new request, beacon or script (src/cli/verify.ts:196 will fail an outside URL).
- Coarse and non-identifying, as `duration_s` is rounded (src/core/payload.ts:31). No timestamps, free text, device or network details (src/core/payload.ts:18).
- Bounded by the validator, which rebuilds the object field by field (src/core/payload.ts:66).
- Untouched by practice (LOG.md, 2026-11-30).

**Files that change.**

| File | Change |
|---|---|
| src/ui/session.ts | collect the measure (outside practice) |
| src/core/types.ts | add it to `Submission["delivery"]` (:128) |
| src/core/payload.ts | add it in `buildSubmission` and validate and copy it in `validateSubmission` (:97-112) |
| sql/schema.sql | nothing if it fits in `delivery` (under 1 KB, :21); a new column needs a new grant review and the header comment (:8-10) updated |
| src/server/stores/supabase.ts, types.ts | only for a new column: the `select` list (:50) and `Row` |
| src/cli/data.ts | add it to `export` if analysts need it |
| README.md "Privacy", src/core/schema.ts:89-91 (default privacy text), docs/config.md | say what is now sent |

Decide what an older page that does not send the field gets. If the field is required, every cached copy of an older page is refused with 400 until it reloads. Keeping the field optional avoids that.

**Tests to extend.**
- tests/payload.test.ts: the field validates; out-of-range and wrong-type values give 400; "unknown fields are stripped" (:37) still holds for anything else.
- tests/review-fixes.test.ts and tests/practice.test.ts: practice does not set it.
- tests/server.test.ts: a submission carrying it is stored (memory and file stores).
- tests/sql.test.ts and tests/supabase-store.test.ts: only for a new column, including that `anon` and `authenticated` still can do nothing (:73).
- tests/cli.test.ts: export output, if it is exported.
- tests/ui-session*.test.ts: the session produces it.

Never weaken an existing assertion to make the new field pass.
