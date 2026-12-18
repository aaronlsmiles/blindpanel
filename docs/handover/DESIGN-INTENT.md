# Design intent: the rules not to undo by accident

This page lists the decisions in blindpanel that look arbitrary but are not. For each one it gives the rule, the reason the record gives, where the code enforces it, which test pins it, and what breaks if you change it.

Every reason below is quoted or paraphrased from a file in this repo, cited inline. Where the record states a decision but not why, this page says "the reason is not recorded". Do not read a reason into those.

Line numbers are as of version 0.6.0 (`package.json`).

## If you change only one thing, read this

1. **Model names never reach the page before the visitor finishes.** Only `reveal.json` may name a model, and `verify` fails the build otherwise. One name in a URL unblinds every rater (README.md, "Why it matters"). See [Blinding](#1-blinding-opaque-codes-and-revealjson).
2. **The wording is locked to an instrument version.** Any change to what a rater reads must come with a new `instrument`, or answers from before and after are mixed without anyone noticing (README.md, "Why it matters": "Wording edited after the pilot makes raters incomparable"). See [The wording lock](#3-the-wording-lock-and-instrument-versions).
3. **The database is append-only, with row-level security forced and no policies.** The browser never talks to the database, and even the server's key cannot change a stored row (sql/schema.sql:5-6, :31). See [Row-level security](#4-row-level-security-forced-with-no-policies).
4. **Nothing personal is stored.** No IP, user agent, cookie or time of day; a rounded duration; the day, not the time (README.md, "Privacy"; sql/schema.sql:8-10). The public promise in README.md depends on it. See [Privacy](#6-nothing-personal-the-day-not-the-time-a-rounded-duration).

## 1. Blinding: opaque codes and reveal.json

**Rule.** Every clip, still and practice item gets a seeded opaque code: `c`, `p` or `x` plus five base32 characters from SHA-256 of the seed and the item id (src/core/codes.ts:9-10). Media are served as `media/<code>.<ext>`, or uploaded under `<code>.<ext>` when remote (docs/blinding.md:7). `study.json` holds codes, media URLs, wording and the seed, and no item ids, labels, metadata or reference-file keys (docs/blinding.md:6). Labels and the reference panel live only in `reveal.json`, which the page fetches only on completion (docs/blinding.md:8).

**Why.** "A model's name in a URL unblinds every rater" (README.md, "Why it matters"). The hand-made page this kit replaced needed "a search for model names over everything that shipped" (README.md, "What it explores"). The kit's codes are seeded separately from the StillDrawn release's own codes, so they do not match it directly (docs/blinding.md:18). The first host's plan chose seeded codes over a plain opaque-paths approach (docs/superpowers/plans/2026-10-28-kit.md, Reconciliation table, "Codes").

**Enforced in.** src/core/codes.ts; src/core/compile.ts; src/ui/app.ts:27 (reveal fetched only at the end).

**Pinned by.** tests/compile.test.ts:40 ("study.json carries no names, ids, labels or reference keys"); tests/codes-text-lock.test.ts:7 and :14 (shape, seed dependence, collisions refused); e2e/synthetic.spec.ts:45 (no `reveal.json` request before finishing).

**If you change it.** Putting an id, label or model name into `study.json` or a media path unblinds every visitor on the honest path, and the compile test and `verify` will fail.

### The verify leak checks

**Rule.** `blindpanel verify` fails when a banned term appears in media URLs, in `study.json`, in any built file except `reveal.json`, or in a file name; when a secret-like file or key ships; when the build links outside `media.origins`; and, with `--media`, when a remote file's response headers name a model or its sha256 differs (src/cli/verify.ts:161-229). Banned terms are a list with optional `/regex/flags` lines and are never shipped (docs/config.md, "Top level", `blinding`).

**Why.** Each leak route was a real one. The scan's first real catch was the HTML element `<h3>`, because one StillDrawn model is called H3, so banned terms keep their own regex flags (LOG.md, 2026-10-28, "A model named H3"). Response headers are checked because custom object metadata can name a model (docs/blinding.md:9). Group labels, captions and practice items are served in `study.json`, so they are scanned too (docs/blinding.md:12; docs/order.md:50).

**Pinned by.** tests/cli.test.ts:44-66 (six doctored builds each fail their named check; `reveal.json` is the one exemption), :97 (model name in a media URL), :103 (`--media`: status, sha256 and headers); e2e/synthetic.spec.ts:129 (the tally names no model).

**If you change it.** Removing a check removes the only thing between a careless upload and an unblinded study. Adding a new served field without adding it to the scan is the quiet version of the same mistake.

### What blinding does not cover, and why that was accepted

- **`reveal.json` is a static file.** Anyone who types its URL can read it. "Blinding protects the honest path through the page. It does not hold a secret: the page has nothing to authenticate a visitor with" (docs/blinding.md:16).
- **Embedded provenance.** Byte-exact clips keep their C2PA credentials. Re-encoding would strip them "but would break the release's byte-identity (and its request not to re-encode), so the example keeps the bytes and says so" (docs/blinding.md:17).
- **Public releases.** A visitor can match bytes or frames against a published release (docs/blinding.md:18).
- **The repository and people.** `study.yaml` maps codes to items, as it must, and someone who has seen the clips is not blind (docs/blinding.md:19-20).

The accepted position: "For a casual visitor, these limits change nothing. For a study whose result depends on blinding, use media that carry no provenance, or say what yours carry" (docs/blinding.md:22). For invited panels, the host adds a gate on every path and never serves `reveal.json` (docs/hosted.md:15).

## 2. The seeded order and the server-side order check

**Rule.** Each visitor's order is derived from the study seed, the part and a random session UUID: SHA-256 seeds xoshiro128**, then Fisher-Yates (docs/order.md:3-8). A Python reference (`scripts/order_ref.py`) prints the vectors the TypeScript is tested against (docs/order.md:10). The server re-derives the order from the session id and refuses a submission whose `order` differs, or which stops inside a block (src/core/payload.ts:77-86; docs/order.md:22). Groups, repeats and the stratified first block are published extensions of the same scheme (docs/order.md, "Repeats", "Groups", "Stratified first block").

**Why.** The order is "a published scheme ... so anyone can recompute it from the session id" (README.md, "How a study works"). The hand-made page it replaced had "a seeded order for each rater" (README.md, "What it explores"). The plan adopted the design pass's scheme and required a Python reference and vectors (docs/superpowers/plans/2026-10-28-kit.md, Reconciliation table, "Order"). The record states the server check (docs/order.md:10) but gives no separate reason for refusing a mismatched order beyond the README's general aim that each quiet failure becomes "a test that fails" (README.md, "Why it matters").

**Enforced in.** src/core/order.ts; src/core/rng.ts; src/core/payload.ts:77-86; `verify` checks that orders are deterministic and differ across sessions (src/cli/verify.ts:147-157).

**Pinned by.** tests/order.test.ts:7-67 (Python vectors, determinism, blocks); tests/groups.test.ts, tests/repeats.test.ts, tests/first-block.test.ts (vectors for each extension); tests/payload.test.ts:48-67 ("reordered clips" and "altered baseline order" give 400).

**If you change it.** Any change to the RNG, the key strings or the shuffle changes every visitor's order, breaks the vectors, and makes past submissions fail re-validation. Each extension was added so that "a study without [it] orders exactly as before" (docs/order.md:38, :52, :67). Keep that property.

## 3. The wording lock and instrument versions

**Rule.** Everything a rater reads is hashed: scales, question text, direction, notes, the part intros, `watch_note`, and captions and practice when present (src/core/lock.ts:26-52). `blindpanel lock` refuses a wording change without an `instrument` bump unless `--force` is given, "for a typo fix before any rating" (src/cli/main.ts:78-79). `verify` fails when the wording and lock disagree (src/cli/verify.ts:72-84). The server refuses a submission from an older instrument (src/core/payload.ts:72), and `report` counts the current instrument only (src/cli/data.ts:72).

**Why.** "Drifting wording. Wording edited after the pilot makes raters incomparable" (README.md, "Why it matters"). The hand-made page checked "the frozen wording ... byte for byte before every deploy" (README.md, "What it explores").

Hash stability is itself a rule. Adding `kind` to the compiled scale "would have changed the instrument hash of every v0.1 study", so an ordinal scale is hashed without `kind` (LOG.md, 2026-10-30, "The hash had to stay put"; src/core/lock.ts:32). Captions and practice are hashed only when present for the same reason (src/core/lock.ts:46-49). Grouping and repeats are design, not wording, so they leave the hash alone (docs/order.md:50; CHANGELOG.md, 0.3.0). Unchanged on-screen copy is treated as a compatibility promise too: the 0.5.0 end-screen line changes only when `extend_size` is set or the panel is one rater (LOG.md, 2026-11-30, "Unchanged copy is a compatibility promise too").

**Pinned by.** tests/codes-text-lock.test.ts:34-43; tests/cli.test.ts:67 ("a wording change without an instrument bump"); tests/v01-compat.test.ts:18 (three hashes from the 0.1.0 code); tests/compile.test.ts:186 ("the lock hashes an ordinal scale exactly as v0.1 did"); tests/practice.test.ts:73, :120.

**If you change it.** Adding a field to `instrumentText` unconditionally changes every existing study's hash, so every deployed lock fails `verify`. Removing a field lets that wording drift unseen.

## 4. Row-level security forced with no policies

**Rule.** Both tables have row-level security enabled and forced, with no policies (sql/schema.sql:126-129). All privileges are revoked from `public`, `anon`, `authenticated` and `service_role`, including the default execute on functions (sql/schema.sql:131-135). Then `service_role` gets schema usage, `select` and `insert` on `submissions`, and execute on `tally()` only (sql/schema.sql:137-139).

| Role | Can | Cannot |
|---|---|---|
| `anon`, `authenticated` | nothing | read, insert, call `tally()`, read `settings` |
| `service_role` | `select`, `insert` on `submissions`; `tally()` | `update`, `delete`, read `settings` |

**Why.** "Only the server-side secret key (service_role) can read or write; the browser never talks to the database" (sql/schema.sql:5-6). "Append-only for the service role: no update or delete, so a leaked key cannot alter collected ratings" (sql/schema.sql:31). The hand-made page had "a store that refused edits" (README.md, "What it explores"). Forced RLS with no policies means "the public roles see nothing"; `service_role` bypasses RLS, "so it relies on the privileges below" (sql/schema.sql:123-125). The secret key goes in the `apikey` header only, because "secret keys are not JWTs, and Supabase rejects them in Authorization" (src/server/stores/supabase.ts:12-16).

**Pinned by.** tests/sql.test.ts:54 (service role inserts, cannot duplicate, update, delete or read settings), :73 (`anon` and `authenticated` can do nothing), :50 (the file applies twice); tests/supabase-store.test.ts:18.

**If you change it.** A policy for `anon` puts the database one leaked publishable key away from every visitor. A `grant update` lets a leaked server key rewrite results. Fix data problems in a new migration run as `postgres`, not by widening `service_role`.

## 5. The caps

**Rule.** A trigger caps inserts at 500 a day and 20,000 in total, read from `blindpanel.settings`, under an advisory lock, and raises SQLSTATE `PT429` (sql/schema.sql:33-69). The server maps that to HTTP 429 (src/server/stores/supabase.ts:45; src/server/handlers.ts:48). The memory and file stores apply the same caps (src/server/stores/memory.ts:4-9). The daily cap counts all studies in the database (src/server/stores/types.ts:36).

**Why.** "Caps against slow-burn spam, with no personal data to rate-limit on" (sql/schema.sql:33). The advisory lock is there "so two sessions cannot both take the last slot" (sql/schema.sql:51). The plan took both caps from the design pass (docs/superpowers/plans/2026-10-28-kit.md, Reconciliation table, "Caps"). Why 500 and 20,000 in particular: the reason is not recorded.

**Pinned by.** tests/sql.test.ts:90 (the daily cap raises `PT429`); tests/server.test.ts:68 (429 from the memory and file stores).

**If you change it.** Without caps, and with no IP to limit on, nothing stops a script filling the database. Raise the numbers in `settings`, not by dropping the trigger.

## 6. Nothing personal: the day, not the time; a rounded duration

**Rule.** A submission carries a random session id, the answers, the order, whether autoplay and keyboard were used, the duration rounded to 10 seconds, and the UI version (src/core/payload.ts:18-35). The validator rebuilds the value from known fields, "so unknown fields never reach a store" (src/core/payload.ts:66). The database sets `received_day` itself, a date with no time, and overwrites any value the client sends (sql/schema.sql:24, :53). The Supabase store does not even send the day (src/server/stores/supabase.ts:36). `export` writes visitors as `V0001…` and never exports session UUIDs (src/cli/data.ts:37-42).

**Why.** "Nothing personal is stored ... No IP, user agent, cookie or time" (sql/schema.sql:8-10); "The database keeps the day a submission arrived, never the time" (README.md, "Privacy"). "The client never chooses the day" (sql/schema.sql:53). The payload has "No timestamps, names or free text: a rounded duration only" (src/core/payload.ts:18). Why 10 seconds in particular, and why session UUIDs are kept out of exports: the reason is not recorded.

**Pinned by.** tests/payload.test.ts:25 (duration rounded to 10 s), :37 (unknown fields such as `userAgent` do not survive); tests/sql.test.ts:65 ("the day is the server's, never the client's"); tests/cli.test.ts:137 (the export does not contain the session).

**If you change it.** The README's privacy section is a public promise. See docs/handover/TELEMETRY.md, "Adding a measure without breaking the promise".

## 7. Flags mark rows; they never reject them

**Rule.** `straightline` (one score on every ordinal clip question, two or more clips) and `too_fast` (under half of clips × `clip_seconds`) are stored with the row and left out of the tally and `report` (src/server/flags.ts:6-17; sql/schema.sql:22-23, :83).

**Why.** "Flags mark a row for the tally to leave out. They never reject it: every submission is stored" (src/server/flags.ts:6). Straightlining counts ordinal questions only, because "a rater may truly pick the same option every time" on a choice question (src/server/flags.ts:9-10; README.md, "Choice scales"). Why half the clip time is the threshold: the reason is not recorded.

**Pinned by.** tests/flags.test.ts:26-40; tests/server.test.ts:90 ("too_fast rows are stored but left out of the tally"); tests/sql.test.ts:81 (an unknown flag is refused by the check constraint).

**If you change it.** Rejecting flagged rows loses data you cannot get back; a new flag needs the SQL check list (sql/schema.sql:23) widened at the same time.

## 8. Choice scales versus ordinal scales

**Rule.** A scale is `ordinal` (the default, exactly five labels) or `choice` (2 to 12 unordered options, answered 1…n). A choice question takes no `direction`, and two options may not read the same (README.md, "Choice scales"; CHANGELOG.md, 0.2.0). Results show no ρ, strip or crowd mean for a choice question; `report` prints nominal α (src/ui/results.ts:299; src/cli/data.ts:80-87). The tally grows `counts` past five only when an option above five is chosen (src/server/stores/tally.ts:14-16; sql/schema.sql:71-73). The limit of 12 must be raised in the schema and the SQL together (sql/schema.sql:95).

**Why.** "Not every question has a 'more or less'" (README.md, "Choice scales"). "The numbers carry no meaning beyond naming the option", and agreement with a panel's average "needs an order" (README.md, "Choice scales"). Two equal options are refused because "the export could not tell them apart" (tests/compile.test.ts:152). An audit found the tally silently dropped options above five, and the results would have printed a ρ between option numbers (LOG.md, 2026-10-30). Why 12 options at most: the reason is not recorded.

**Pinned by.** tests/compile.test.ts:123-201; tests/payload.test.ts:89-121; tests/tally.test.ts:13-25; tests/sql.test.ts:119 (SQL and JS agree up to 12); tests/ui-results-choice.test.ts.

**If you change it.** A sixth label on an ordinal scale changes the v0.1 hash rule; a mean of option numbers is meaningless; a thirteenth option is dropped by the SQL tally unless both limits move.

## 9. Hovers under `(hover: hover) and (pointer: fine)`, and the ease rules

**Rule.** Every `:hover` rule in the rating UI sits under `@media (hover: hover) and (pointer: fine)`, and the 160 ms ease is declared on the hover state only, so a choice made by key or tap changes at once (src/ui/style.css:243-249, :313-321). Under `prefers-reduced-motion: reduce`, transitions are off (src/ui/style.css:552-556).

**Why.** A motion review found "the options' and buttons' hover fill wasn't gated to devices that hover, and their 160 ms ease applied to every change of state, so a choice made with a number key faded in and a tap on a phone left its fill behind" (LOG.md, 2026-10-29; STATUS.md, round 8; CHANGELOG.md, 0.1.0). The first test could not fail, because Chromium's phone emulation never applies `:hover`, so the test reads the stylesheet instead (LOG.md, 2026-10-29).

**Pinned by.** e2e/synthetic.spec.ts:191 ("a number key selects at once, and only a hovering pointer gets a hover fill"): it fails on any `:hover` rule outside a `(hover: hover)` media rule and on any transition after a key press.

**If you change it.** Moving the transition onto the base state brings back the fade on keyed answers, the most frequent action in a session (e2e/synthetic.spec.ts:213).

## 10. The cascade layer

**Rule.** All kit CSS sits in `@layer blindpanel` (src/ui/style.css:1-3; src/viewers/style.css:4). Hosts put their resets in a layer declared before it and leave their theme unlayered (docs/deploy.md:41-47). The kit sets `list-style` itself where it relies on list numbers or bullets (CHANGELOG.md, 0.1.0).

**Why.** "Everything sits in one cascade layer, so a host's unlayered rules win without !important" (src/ui/style.css:1-2). In the first host, an unlayered `button { color: inherit }` made the primary buttons unreadable (CHANGELOG.md, 0.1.0, "Docs"). A host's list reset in a lower layer still removed the scale keys' numbers, because "the kit never said `list-style` itself" (LOG.md, 2026-10-29).

**Pinned by.** e2e/synthetic.spec.ts:136 (a host font and layered reset), :178 (scale keys keep their numbers under a host's layered list reset).

**If you change it.** Unlayered kit rules would beat a host's theme, and hosts would need `!important` to restyle anything.

## 11. Other decisions made on purpose

| Rule | Why (cited) | Enforced / pinned |
|---|---|---|
| The tally is edge-cached for 5 minutes; after the visitor's own opt-in the page asks once with `fresh: true`. | Without it "a visitor who had just added their ratings could read '0 visitors' for up to 5 minutes" (CHANGELOG.md, 0.1.0). | src/server/handlers.ts:63; src/ui/results.ts:271; src/ui/app.ts:48-49 / tests/server.test.ts:73; e2e/synthetic.spec.ts:129 |
| Submit needs an exact `Origin` from an allowlist. | "Required: browsers always send Origin" (src/server/handlers.ts:15). `dev --lan` lists IP literals, because matching Origin to Host "would also accept a DNS-rebinding site" (LOG.md, 2026-11-30). | src/server/handlers.ts:29 / tests/server.test.ts:60; tests/dev-lan.test.ts:52-83 |
| `dev --lan` listens on RFC 1918 addresses only, never `0.0.0.0`. | "so a VPN or a public interface stays closed" (LOG.md, 2026-11-30). | tests/dev-lan.test.ts:83 |
| Plain-JS SHA-256 and UUID fallbacks outside a secure context. | Browsers give `crypto.subtle` and `randomUUID` only to secure contexts, so the page threw on a LAN address (LOG.md, 2026-11-30). Same digest, so the same orders. | src/core/sha256.ts; src/core/session-id.ts / tests/insecure-context.test.ts:43 |
| Practice answers never touch the submission, storage, `duration_s` or the `keyboard` flag. | "Practice leaked one bit" through the keyboard flag (LOG.md, 2026-11-30). | tests/review-fixes.test.ts:22; tests/practice.test.ts:229 |
| Repeats count once in statistics. | "a repeat is an attention check, not another clip to agree on" (src/cli/data.ts:73). | tests/repeats.test.ts:128; tests/ui-results-repeats.test.ts |
| The SQL `tally()` skips a malformed row instead of raising. | A hand-inserted bad row "could make the SQL tally() raise for everyone" (LOG.md, 2026-10-28). | sql/schema.sql:93-94 / tests/sql.test.ts:97 |
| SQL `tally()` and JS `tallyRows()` must agree. | One is "the reference tally" for the other (src/server/stores/tally.ts:4; sql/schema.sql:74). | tests/sql.test.ts:97, :119 |
| Tabular figures only where numbers line up. | In some faces `tnum` widens `. , : %`, so prose read "0 . 78" (LOG.md, 2026-10-29). | e2e/synthetic.spec.ts:76-79 |
| The rating kit and the viewers ship in separate releases. | "so a viewer fix never forces re-verifying the instrument" (LOG.md, 2026-11-30, "Why"). | CHANGELOG.md, 0.5.0 and 0.6.0 |
| The page bundle has no runtime dependencies and no third-party scripts. | So `blindpanel build` makes a static site without a bundler (docs/superpowers/plans/2026-10-28-kit.md, "Architecture"). Why no third-party scripts beyond that: not recorded. | src/cli/verify.ts:196 / tests/cli.test.ts:33, :56 ("an external script") |
| `delivery.ui` equals the package version. | The reason is not recorded. | src/core/payload.ts:6 / tests/payload.test.ts:128 |
| The submit body is capped at 16 KB. | The reason is not recorded. | src/server/handlers.ts:23 / tests/server.test.ts:60 |
| `min_crowd_n` (default 5) hides small tally cells. | The reason is not recorded. | src/server/stores/tally.ts:21-24; sql/schema.sql:105 / tests/tally.test.ts:25 |
