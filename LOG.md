# blindpanel: process log (public)

## 2026-10-28: v0.1 built in one session

**Criteria first.** STATUS.md froze success, a kill rule and a £0 budget before any code.

**Order of work.**
1. The visitor-order scheme, against vectors from a stdlib-only Python reference: 12 of 12 matched on the first run.
2. The study schema and the compiler.
3. The stats.
4. The StillDrawn example's reference data, copied unchanged from the public release.
5. The golden tests: ordinal α 0.2087697206147856 (register) and 0.4776558778120862 (sameness), and all ten per-metric ρ, each matched to 1e-12 on the first run. The α code is a line-for-line port of the release's frozen analysis, so its summation order matches.
6. Payload validation, the stores, and the SQL. The SQL was tested in PGlite (Postgres in WebAssembly) with Supabase's three API roles recreated.
7. The UI, the CLI and the end-to-end tests.

**Surprises worth keeping.**
- **A model named "H3".** The blinding scan's first real catch was the HTML element `<h3>`, because one of StillDrawn's models is called H3. Banned terms now keep their own regex flags: `/\bH3\b/` is case-sensitive, and the lowercase `h3-fal` and `_h3` forms are listed separately.
- **A test that couldn't fail.** "Reordered baseline" passed because block 1 held a single still. The test now adds a foreign still instead.
- **A strong rater.** A visitor who answers exactly the panel's mean does not beat every rater under leave-one-out: one rater tracked the mean more closely (ρ 0.955 against 0.948). The test now states the definition rather than the hoped-for outcome.
- **Accessible names.** Chromium named a radio "2 , Mostly not", with a space taken from a visually hidden span. Each radio now carries an explicit name, "2, Mostly not".
- **One bad row.** A hand-inserted malformed row could make the SQL `tally()` raise for everyone. The guard now sits inside the lateral call, and a test inserts such a row.

- **A class-name collision.** A new legend class reused the intro's `.bp-key` name, and its `nowrap` made the page 594 px wide on a 390 px phone. The e2e suite caught it as a tap landing on the wrong element. The class is renamed, and every screenshot now asserts there is no horizontal overflow.

**What blinding can't do.** The 20 StillDrawn clips are byte-identical to the release, so their C2PA credentials remain. The docs say so (docs/blinding.md). `reveal.json` is a static file, so a direct request reads it.

**Spend:** £0.

## 2026-10-29: the first host's design pass

StillDrawn Explorer's design pass looked at the kit inside a real page and found five things the synthetic example never showed.

- **Tabular figures on every word.** The kit set `tabular-nums` on all of its text. In the host's face (Schibsted Grotesk), `tnum` also gives `. , : % ×` a digit's width, so sentences read "0 . 78" and "first , then". The kit's default face (system-ui) doesn't do that, which is why it went unseen. Tabular figures now sit only where numbers line up: tables, the strip's scale and the progress count.
- **A reveal table that broke words.** `overflow-wrap: anywhere` on the whole table let a phone split "Open", "Clip 1" and "LTX-2.3". The 320 px wide-font test didn't catch it, because the synthetic example's labels are short; the check runs on the StillDrawn session too now, where it failed on all eight "Open" links first.
- **A legend on its rule.** Each question's `<legend>` sat on its fieldset's top border, with the rule running on after it. It is floated now, so it sits under the rule, as the intro's questions do.
- **Numbers that belonged to the browser.** The intro's scale keys used the browser's own list numbers, and the results' caveats its bullets. The host's list reset, in a layer below the kit's, still removed them: the kit never said `list-style` itself.
- **A stale build under test.** The e2e suite serves `dist/`, so a run straight after a source edit tests the old code. Every round now builds first.

After an opt-in, the results also ask for the tally once more with `fresh: true`, so the visitor who just added their ratings is counted (the endpoint is cached at the edge for five minutes).

A motion review the same afternoon found one more: the options' and buttons' hover fill wasn't gated to devices that hover, and their 160 ms ease applied to every change of state, so a choice made with a number key faded in and a tap on a phone left its fill behind. The ease now runs only while a pointer hovers. The first test for it couldn't fail: in Chromium's phone emulation a synthetic pointer never triggers `:hover`, so the test now reads the stylesheet and requires every `:hover` rule to sit under `(hover: hover)`.

## 2026-10-30: choice scales (0.2)

An audit before any code found two places the "five labels" assumption lived that nobody had listed.

- **The tally dropped options silently.** `sql/schema.sql`'s `tally()` kept only `^[1-5]$` and built five counts, and the JS tally pre-filled `[0,0,0,0,0]`. A twelfth option would have been stored and then missing from the crowd numbers (SQL) or counted as `NaN` (JS). Both now grow the counts to the highest option chosen, keeping the old five-entry shape for ordinal data.
- **The results page assumed order.** "Where you land", the 1–5 strip and the crowd mean would have printed a Spearman ρ between option numbers. Choice questions now get no section there.

Other things worth keeping.
- **The hash had to stay put.** Adding `kind` to the compiled scale would have changed the instrument hash of every v0.1 study. The lock serialises an ordinal scale without `kind`, and `tests/v01-compat.test.ts` pins three hashes computed from the 0.1.0 code.
- **A test that would have stopped meaning anything.** The SQL parity test's hand-made bad row used the value 9 as "out of range"; with 12 options 9 is valid. It uses 13 now.
- **The ordinal α stayed bit-identical** by moving the coincidence matrix into a shared function and changing only the difference function; the goldens still match to 1e-12.
- **CSV quoting arrived with the option label.** Labels may hold commas ("Leaned in, slowly"); no other CSV cell could.

**Spend:** £0.

## 2026-11-30: rating your own sitting from a phone (`dev --lan`)

- **The origin check was the smaller problem.** The dev server accepted answers from localhost origins only, so a phone's Send would be refused. Over `http://192.168.x.x` the page never got that far: browsers give `crypto.subtle` and `crypto.randomUUID` only to secure contexts, and Chromium and WebKit (phone emulation) both threw on the session's first line. A plain-JS SHA-256 and a UUID from `getRandomValues` stand in where those are missing; the order vectors pass through both paths.
- **IP literals, not "Origin equals Host".** Matching Origin against the Host header would also accept a DNS-rebinding site, whose two headers agree with each other. The allowlist names each private address and port, so another site's Origin can never be on it.
- **Private addresses only.** `--lan` listens on each RFC 1918 address beside localhost, not on `0.0.0.0`, so a VPN or a public interface stays closed. With no private address it refuses to start.

**Spend:** £0.

## 2026-11-30: 0.5.0 (rating additions) and 0.6.0 (viewers), staged

**Why.** A public study wanted things 0.4.0 couldn't do: two practice clips before the scored ones, a first block holding one clip from each of nine shots, a line per shot saying what it asks for, extension in blocks of nine, and "where you land" against a single reference rater. Separately, a page wanted to show a clip beside its source with a frame scrubber over a measure curve. The two went into two releases, so a viewer fix never forces re-verifying the instrument.

**Order of work.** The rating half came first, test-first:
1. The single-reference path.
2. `extend_size`.
3. The stratified first block, with the Python reference and vectors written before the TypeScript.
4. Captions in the lock.
5. Practice.
6. A small example using every new key.

An independent review then found no blockers and seven fixes, each made test-first. The viewers followed on their own branch.

**Surprises worth keeping.**
- **Practice leaked one bit.** Answering a practice clip with the keyboard set the submission's `keyboard` flag. Practice now leaves every submitted field alone.
- **Unchanged copy is a compatibility promise too.** Rewording the end-screen line for every study would have changed a pinned study's screen without changing its hash. The old line stays unless `extend_size` is set or the panel is one rater.
- **The frame tests needed a clip that says which frame it is.** Each synthetic frame carries its own number as ten black or white cells, so the seek test reads the landed frame from a canvas, in Chromium and in WebKit.
- **A schema shared across languages caught a real gap at once.** Validating the first real take table against the viewers' schema failed on colour stills, which have no clip. Stills are cost rows outside the contract, and the check now says so.
