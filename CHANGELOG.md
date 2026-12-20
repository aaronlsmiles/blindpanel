# Changelog

## 0.7.0 (2026-12-20)

- Marks: `parts.clips.marks` (1–6 `{id, label}`) and `marks_heading` (default "Marks, not scored"). Optional, unscored checkboxes under a scored clip's questions, for a rater's own flags such as "Standout" or "Poor". They are native checkboxes in their own group (not a question: the 1–5 keys still answer only questions), never on stills or in practice, kept with the saved progress (reload and Back keep them), and never touch a score, flag, tally, statistic, reference rating or `verify` check. A mark `id` must be unique and not a question id. The marks and heading are served in `study.json` and hashed in the lock only when present, so a study without marks keeps its hash. See docs/config.md, "Marks".
- Submissions may carry `marks: { clips: { <code>: [<id>, …] } }` (format stays `blindpanel/1`); empty lists are dropped and `marks` is omitted when nothing was ticked. A study without marks refuses a submission with a `marks` key. Store rows carry `marks` only when present, so a study without marks stores exactly the rows it did before. `blindpanel export` adds a `marks` map to each visitor's file and a `marks.csv`.
- **Migration for Supabase hosts:** re-run `sql/schema.sql` (safe to repeat). It adds `marks jsonb not null default '{}'`. Inserts from a study without marks work with the old schema, but a study with marks, `export` and `report --store supabase` need the column.
- With marks and the default `privacy` line, the served line adds "any marks you ticked", because the opt-in sends them; a study without marks keeps its line word for word, and an author's own line is served as written. README's "Privacy" lists marks. docs/config.md notes the 4 KB database limit on marks.
- `examples/rating-kit` shows four marks (its instrument is now "2"). `UI_VERSION` is `blindpanel@0.7.0`.
- A handover pack in `docs/handover/` for a team taking the kit over cold: README (reading order), ARCHITECTURE (flow, exports, CLI, SQL, tests and known gaps a to n), INTEGRATION-CHECKLIST (numbered steps from clone to deploy, and recipes for common changes), DESIGN-INTENT (the rules not to undo by accident, with their recorded reasons), TELEMETRY (what is sent, stored and counted, and what is not) and PICKUP-LOG (two cold pickups by fresh AI agents: no blocking stall; the six minor ones fixed). Documentation only; no change to the package.
- `examples/synthetic/host/`: a reference host page that mounts the panel with `mountSession` and `mountResults` in a page of its own, with a small Node server over `blindpanel/server`'s handlers; `examples/synthetic/README.md`; `e2e/host.spec.ts` runs it in the four default projects (144 end-to-end tests).
- Docs: README's version line reads 0.6.0; `docs/deploy.md` points at the host example; `docs/blinding.md` no longer promises a "seen these already?" flag; `docs/hosted.md` no longer points at a host outside this repository.

## 0.6.0 (2026-11-30)

- Viewers: `blindpanel/viewers` (JS), `blindpanel/viewers/style.css` and `blindpanel/viewers/schema`. Two framework-free custom elements in the light DOM, styled in `@layer blindpanel` through the `--bp-*` tokens: `<bp-clip-compare>` (a clip beside its source panels, or two clips on one clock in time, with per-clip fps and frame count; play, frame step, speed, "play both from the start"; credits and the original's link; an author's caption kept) and `<bp-scrubber for="id">` (a curve of a per-frame measure with frame 0's baseline, a break marker, click, drag and keyboard seeking as a slider, a text table, an honest empty state). They couple by events only (`bp-take`, `bp-timeupdate`, `bp-seek`). One input path, a `src` holding a take JSON URL, with a shared fetch cache and `loadTake`, `loadTakesIndex`. Server-rendered `<video controls>`, image and caption inside the element still work without JavaScript and are upgraded. `preload="none"`, a poster, reserved size and an off-screen pause; no autoplay unless asked, never under reduced motion. See docs/viewers.md.
- The take format 1 (`src/viewers/take.ts`) with a generated `schema/take.schema.json` (`npm run schema` now writes both schemas). The page bundle imports no package: a hand-written reader checks the take, and a test keeps it in step with the zod schema.
- `examples/viewers`: synthetic CC0 clips (each frame carries its number as ten black or white cells), takes and two pages, with `media/make.sh`; `scripts/serve.mjs` serves a folder with range requests. End-to-end tests in Chromium and, for the seek spec only, WebKit (`npx playwright install webkit`, now part of `npm run setup` and CI).

## 0.5.0 (2026-11-30)

- `parts.clips.extend_size`: with `extend: true`, the rest of the order is served in blocks of this many clips (the last may be shorter), each with its own end screen offering "See where you land" (submits the finished blocks) or "Rate N more". Without it, the rest is one block, as before. The end-screen line about the panel now reads "The reference panel rated all N. You can rate more first if you like." (docs/order.md, "Sessions and blocks").
- "Where you land" with one reference rater: `landing()` returns ρ against that rater directly (`single_reference: true`, no leave-one-out rater rhos, no panel α), and the results page calls them "the reference rater", with no rater table, panel α or "each rater against the others". Multi-rater panels are unchanged.
- Practice: `items.practice` (`id`, `reference`, `file`, required `sha256`, optional `group`) and `parts.practice.intro`. Practice clips come after the study intro, each screen marked "Practice", with the clip questions. They have their own opaque codes (`x…`) and their own part of `study.json`, never in the clip items or a participant order, so a payload that names one is refused. Answers are in memory only; `duration_s` leaves practice out; a reload mid-practice restarts it, and a `practice_done` flag resumes at the clips. The intro and each item's `sha256` and `group` are inside the lock, only when practice is present.
- `parts.clips.first_block: { stratify_by: group }`: the first block holds one clip from each group, drawn by a published order (docs/order.md, "Stratified first block"; `order_with_first_block` in `scripts/order_ref.py` and new vectors; the existing vectors are unchanged). Refused with `repeats`, with `grouped`, and when `session_size` is not the number of groups. `verify` checks that every drawn first block covers each group once. `withFirstBlock` is exported.
- `group` is allowed on a clip without `grouped` when `first_block` or `captions` uses it, and is served in `study.json` whenever present.
- `parts.clips.captions`: one line per group, shown on each clip and practice screen of that group, hashed in the lock as a map (only when present). Every group in use needs a caption and every caption a group.
- docs/config.md and docs/blinding.md: the new keys, their refusals, what is served, and where an open-data sentence goes (`parts.clips.intro` and `privacy`; no new key).
- `examples/rating-kit`: a small CC0 study that uses every key above, with unit and Chromium end-to-end tests. A test pins the wording hash of a locked instrument-2 bench study.
- Block rule published: `blocks()` in `scripts/order_ref.py` with vectors, `splitBlocks` in TS, and a `verify` check that every drawn order's blocks are `session_size`, then the rest or `extend_size` each.
- `study.json` carries `single_reference: true` only when the reference panel is one rater (a panel of several leaves it as before), so the page can word its copy for "the reference rater" (end screen, crowd line, "About the reference rater"); its ρ counts the clips both rated. Without `extend_size`, a panel of several keeps the old end-screen line.
- Keys pressed in practice no longer set `delivery.keyboard`. A practice item's reference panel `sha256` is inside the lock with the practice entry.
- Regenerated `schema/study.schema.json`.

## 0.4.0 (2026-11-30)

- `blindpanel dev --lan` (off by default), for rating a sitting on a phone on the same Wi-Fi. The server also listens on each of the computer's private IPv4 addresses (RFC 1918; never `0.0.0.0`). It prints each LAN URL with a warning that anyone on the network can open the page, and accepts submissions whose `Origin` is that address and port. Every other origin is still refused, including a DNS-rebinding site on the same port: the allowlist holds IP literals, not "Origin equals Host". It refuses to start without a private address, or with `--host` beside it. Without the flag, the addresses served, the origins accepted and the output are unchanged.
- Fix: the page could not start outside a secure context. Browsers give `crypto.subtle` and `crypto.randomUUID` only to HTTPS and localhost pages, so on `http://<LAN address>` the session threw before its intro. `sha256` now falls back to a plain-JS SHA-256 (the same digest, so the same orders), and the session id to a v4 UUID from `getRandomValues`. Where both APIs exist, the page calls them as before.
- Grouped order: `parts.clips.grouped: true` with a `group` on every clip shows each group's clips back to back, for example several takes of one shot. The group labels are shuffled from `"<seed>:groups:<participant>"`, then each group's clips from `"<seed>:clips:<participant>:<group>"` (docs/order.md, "Groups"; `scripts/order_ref.py`'s `order_with_groups` is the reference, and `tests/groups.test.ts` checks its vectors). `withGroups` is exported. The server derives and checks a grouped order exactly as any other.
- The schema refuses a clip without a `group` in a grouped study, a `group` in a study that is not grouped, and repeats in a grouped study.
- A study without `grouped` compiles and orders exactly as in 0.3: its `study.json` has no `grouped` key and no `group` on any item, and the existing order vectors are unchanged. Grouping is design, not wording, so the instrument hash is unchanged.
- `study.json` carries each clip's `group` (the page needs it to derive the order). `verify`'s banned-term scan of `study.json` covers the labels, and a new check, "grouped orders keep each group's clips together", runs for grouped studies.
- Regenerated `schema/study.schema.json`. `delivery.ui` reads `blindpanel@0.4.0`.

## 0.3.1 (2026-11-09)

- `mountSession(..., { intro })`: a host that reveals nothing replaces the intro's "Model names stay hidden until you finish." with its own sentence, or with `false` shows only the count of stills and clips; without the option the intro is unchanged. `delivery.ui` reads `blindpanel@0.3.1`.

## 0.3.0 (2026-11-08)

- Attention repeats: `parts.clips.repeats` (`min_gap`, `items: [{of, position}]`). Each repeat has its own seeded code (the id `<clip id>#repeat`), shows its original's clip and still, and is placed by a published extension of the order scheme (docs/order.md, "Repeats"; `scripts/order_ref.py` is the reference). Repeats are not wording: the instrument hash is unchanged. A study without repeats compiles and orders exactly as in 0.2.
- The schema refuses a repeats layout that the order search cannot place: one that no draw satisfies, or one whose chance per draw is below 0.0028, so that all 10,000 draws could fail (docs/order.md, "Repeats"; `repeatPlacementChance`). `withRepeats` refuses a repeat whose original is not among the clips, or whose code is also an original's.
- Repeats count once. The results page leaves them out of its statistics (n, ρ, α with you added, the strip, the baseline-adjusted mean), and `blindpanel report` leaves them out of the crowd α and its clip count. `verify` checks reference ratings for the original clips only and reports an order that cannot be drawn as a failed check. `blindpanel export` writes a repeat's answers as rows of their own, keyed `<ref>#repeat`. `originalClipCodes(study)` lists a study's own clips.
- `mountSession(..., { end: { text, button } })`: a host that sends the answers itself replaces the end screen's sentence and button. The offer to rate the remaining clips is left out.
- `mountSession` resumes saved progress only when the host gave no `session` or the saved progress is for the same one. A reload still resumes; a second participant in the same browser starts fresh on their own session, where before their Send carried the first participant's session.
- `derivedSession(key)`: a fixed v4 session id from a key, for hosts that give each invited participant a fixed order.
- docs/hosted.md: hosting a study for invited raters.
- `delivery.ui` reads `blindpanel@0.3.0`.

## 0.2.0 (2026-11-08)

- **Upgrade step (required for choice scales): re-run `sql/schema.sql` on any live database.** It is safe to repeat and keeps the same function signature. Until it is re-run, `tally()` drops options 6–12 from the crowd counts; the raw submissions are still stored, so nothing is lost, and nothing changes for studies that only use ordinal scales.
- Choice scales: `scales.<id>.kind` is `ordinal` (the default; exactly 5 labels, unchanged) or `choice` (2–12 unordered options, answered 1…n). Every 0.1 `study.yaml` still validates and compiles to the same instrument hash (`tests/v01-compat.test.ts` pins three of them).
- The compiled `Scale` gains `kind` and `max`. `study.json` now carries `kind: "ordinal"` on ordinal scales; the instrument hash does not (an ordinal scale hashes exactly as in 0.1).
- The payload check accepts 1…max per question. A choice question may not set `direction`; two options may not read the same.
- The page renders n radios for a choice question, in a labelled `radiogroup`. Keys 1–9 select the first nine options and 0 the tenth; the 11th and 12th are clicked. No ordinal key, endpoints or direction text appear, and the shortcut line names the keys that exist.
- Results skip choice questions: no ρ, bias, strip or crowd mean for answers with no order.
- The `straightline` flag looks at ordinal questions only.
- `krippendorffNominal` (blindpanel/stats) beside the ordinal α; `blindpanel report` prints it for choice questions. Checked by hand on four small examples (8/15, 0, 9/37, 8/13).
- `blindpanel export`: `ratings.csv` keeps its columns in order and appends `option`, the label the visitor saw (also for ordinal answers). Cells holding a comma, quote or line break are quoted. The per-visitor JSON files are unchanged.
- Tally: `counts` has five entries, or as many as the highest option chosen. `sql/schema.sql`'s `tally()` (same signature; re-run the file, it is safe to repeat) counts options 1–12, where it counted 1–5 and dropped the rest.
- `delivery.ui` reads `blindpanel@0.2.0`.
- New example `examples/choice` (CC0; choice questions on stills and clips, no reference panel), verified by `npm run setup` and exercised in e2e on port 5312.
- Regenerated `schema/study.schema.json`.
- Fix: `verify`'s "every clip has reference ratings" check read a baseline question's columns (one per still) as if they were clip columns. In a study with a baseline question, a clip past the number of stills was never flagged, and a clip within that number could pass on a still's ratings. The check now reads the clip questions only.

## 0.1.0 (2026-10-30)

- Study config (`study.yaml`) with a generated JSON Schema, seeded opaque codes and a wording lock.
- Visitor order: SHA-256 → xoshiro128** → Fisher–Yates, with a Python reference implementation.
- Framework-free rating UI: native radios in fieldsets, a both-answered gate, keyboard shortcuts, live announcements, reduced motion, saved progress.
- "Where you land": leave-one-out agreement, bias, α with you added, metric correlations beside published values.
- Submit, tally and keep-warm handlers over memory, file and Supabase stores; `sql/schema.sql`.
- CLI: `init`, `validate`, `build`, `dev`, `verify`, `lock`, `export`, `report`.
- Examples: `synthetic` (CC0, offline) and `stilldrawn` (CC BY 4.0, reproduces the published α and ρ to 1e-12).
- Fix: hover fills and their 160 ms ease were not gated to hovering pointers, so a tap on a phone left an option or button filled, and choosing with a number key faded the selection in. Hovers now sit under `(hover: hover) and (pointer: fine)`, and the ease applies only while the pointer hovers; a choice made by key or tap changes at once.
- Fix: the metric table's number cells wrapped nowhere, so in a host font wider than the default, or on a 320 px phone, the results were wider than the screen. They now wrap between the value, its n and the interval's ends.
- Fix (tests): the e2e overflow check compared against `innerWidth`, which grows to fit overflowing content under mobile emulation, so it could not fail in the 390 px projects. It now compares against the configured viewport.
- `loadTally({ fresh })`: the results call it with `fresh: true` once, after the visitor's own opt-in succeeds, so a host can read past the tally's edge cache; the standalone page adds a random `?fresh=` key. Before, a visitor who had just added their ratings could read "0 visitors" for up to 5 minutes.
- Tabular figures only where numbers line up or update (tables, the strip's scale, progress). On all text, some faces' `tnum` also widens `. , : %`, so sentences read "0 . 78".
- Fix: the reveal table let every cell break anywhere, so on a phone it split "Clip 1", model names and "Open" mid-word. The clip and the link never wrap, a model's name wraps only at spaces, and the details wrap at spaces and hyphens.
- Fix: each question's legend sat on its fieldset's top rule, with the rule running on after it; it now sits under the rule, as in the intro.
- Fix: the intro's scale keys relied on the browser's list numbers, so a host's list reset (even in a lower layer) dropped the 1–5 and, in Safari, the list semantics; `.bp-key` now sets `list-style: decimal` itself, and the results' caveats `list-style: disc`.
- The StillDrawn example's title is now "StillDrawn's human check" (it repeated the host page's own heading, "Rate it yourself"). Not part of the instrument lock.
- Fix: the crowd count printed "1284 visitors"; counts now group thousands ("1,284").
- Display copies of stills: a panel can list `display` copies (`width`, optional `file` and `sha256`; remote files default to `<code>-w<width>.webp`). The page offers them as a `srcset` with `sizes` that match the kit's layout, and keeps the original as `src`; `verify --media` checks each copy. The StillDrawn example now lists WebP copies at 640 and 960 px and full width (quality 92; 21.3 MB of PNG stills become 3.4 MB at full width), made by `prepare.mjs`. The six raters saw the PNGs.
- Docs: hosts must put global resets in a cascade layer declared before `blindpanel`; an unlayered `button { color: inherit }` made the kit's primary buttons unreadable in the first host (docs/deploy.md).
