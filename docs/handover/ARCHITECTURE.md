# Architecture

This page says what blindpanel is made of and how the parts connect. It is for a developer who has never seen the kit. Read [README.md](README.md) (this pack's front page) first.

Facts are as of version 0.6.0 (`package.json`). Every claim names a file; line numbers can drift, so search for the function name if a line is off. The reasons behind the odd-looking rules are in [DESIGN-INTENT.md](DESIGN-INTENT.md). What is sent and stored is in [TELEMETRY.md](TELEMETRY.md). Neither is repeated here.

## 1. What the kit is

blindpanel is an MIT-licensed TypeScript kit for blinded human rating of generated video. An author writes one `study.yaml`. The CLI compiles it into a static page (`study.json` plus media under opaque codes), a separate `reveal.json` that names the models, and a lock file that freezes the wording. A browser module (`mountSession`) runs the rating with a per-visitor seeded order. A second module (`mountResults`) shows where the visitor lands against a reference panel. Three small server handlers (submit, tally, keep-warm) take an opt-in submission and serve a crowd tally over a memory, file or Supabase store. `export` and `report` read the store back out. A separate pair of custom elements (`<bp-clip-compare>`, `<bp-scrubber>`) plays clips beside their source stills; they share no state with the rating flow. The kit has two runtime dependencies (`yaml`, `zod`; `package.json`) and no framework.

## 2. The flow

```
AUTHOR TIME (Node: your machine or CI)

  study.yaml  (+ media/, banned-terms.txt, reference/ratings-*.json, metrics.json)
      |
      |  loadStudy  src/cli/load.ts:15
      |    YAML parse -> zod StudyConfig (src/core/schema.ts) -> compile (src/core/compile.ts:54)
      v
  Compiled { study, reveal, lock, media, checks, banned, refs }
      |
      +-- blindpanel lock ---> study.lock.json   { instrument, text_sha256 }
      |
      +-- blindpanel build --> <out>/index.html
      |                        <out>/study.json     (codes, wording, seed, URLs; NO model names)
      |                        <out>/reveal.json    (labels, meta, reference ratings, metrics)
      |                        <out>/media/<code>.<ext>   (local media only)
      |                        <out>/blindpanel/{ui,core,stats}/*.js + ui/style.css  (15 modules + the stylesheet)
      |
      +-- blindpanel verify -> reads lock, compiled study, optionally <out> and remote media

RUN TIME

  BROWSER                                              YOUR SERVER (any Request -> Response host)
  index.html, or your own page
    fetch study.json, then media
    mountSession(el, study)
      participantOrder(seed, session UUID)  src/core/order.ts:130
      progress kept in localStorage only
    emits "complete" { submission }
    fetch reveal.json   <- first and only request for it
    mountResults(el, { study, reveal, submission, onSubmit, loadTally })
      stats computed in the browser
      opt-in:  POST /api/submit -----------------> createSubmitHandler
                                                    validateSubmission -> flagsFor -> store.insert
      read:    GET  /api/tally?fresh=<uuid> -----> createTallyHandler -> store.tally
                                                   createKeepwarmHandler (daily cron) -> store.tally
                                                   store: memory | file (JSONL) | Supabase (PostgREST)
                                                                                    |
                                                                         sql/schema.sql (blindpanel schema)

ANALYSIS (Node)

  blindpanel export / report --store file|supabase --> store.rows(study)
      --> ratings-V0001.json ... + ratings.csv   /   a text report of agreement
```

In words:

1. **Compile.** Every clip, still and practice item gets a code: `c`, `p` or `x` plus five base-32 characters taken from `SHA-256("<seed>:code:<kind>:<id>")` (src/core/codes.ts:10). The same seed and ids always give the same codes. Item ids, labels and metadata go only into `reveal.json` (src/core/compile.ts:183-190).
2. **Lock.** `lock` hashes everything a rater reads (src/core/lock.ts:27-52) and writes `study.lock.json`. `verify` recomputes it.
3. **Build.** `buildSite` (src/cli/site.ts:58) deletes the output folder, then writes the page, both JSON files, local media renamed to `media/<code>.<ext>`, and only the browser modules the page imports (`browserModules`, src/cli/site.ts:11). A test checks that no `zod`, `yaml`, schema, server or CLI file reaches the build (tests/cli.test.ts:33).
4. **Order.** The visitor's order is computed in the browser from the study's public `seed` and a random version-4 session UUID: SHA-256 seeds xoshiro128**, then Fisher-Yates ([docs/order.md](../order.md); reference implementation `scripts/order_ref.py`). The server recomputes the same order and rejects a submission that differs (src/core/payload.ts:77-86).
5. **Session.** `mountSession` (src/ui/session.ts:83) keeps progress in `localStorage` under `blindpanel:<study id>:<instrument>` (line 85). Nothing leaves the browser until the visitor opts in.
6. **Complete.** `finish()` (src/ui/session.ts:365) builds the `Submission` and emits `complete`. The standalone page (src/ui/app.ts:24) and the reference host (`examples/synthetic/host/index.html`) both fetch `reveal.json` only inside that handler, then call `session.destroy()` and `mountResults`.
7. **Opt-in.** `mountResults` calls your `onSubmit` (a POST to `study.endpoints.submit`) and `loadTally`. `loadTally({ fresh: true })` is called once after a successful opt-in so the count is read past the five-minute edge cache.
8. **Store.** `createSubmitHandler` (src/server/handlers.ts:22) checks method, content type, `Origin`, size, then `validateSubmission`, computes flags (src/server/flags.ts), and inserts.

## 3. Modules and package exports

Source is `src/`, compiled to `dist/` by `npm run build` (`tsc -p tsconfig.build.json`, then `scripts/copy-assets.mjs` copies the two stylesheets). `dist/` is git-ignored. Run `npm run build` after every checkout, because tests/cli.test.ts and `bin/blindpanel.mjs` use `dist/`.

| Export (package.json `exports`) | Built file | Holds | Runs in |
|---|---|---|---|
| `blindpanel` | `dist/core/index.js` | `StudyConfig` (zod), `compile`, `participantOrder`, `withGroups`, `withRepeats`, `derivedSession`, `shuffle`, `sha256Hex`, `instrumentText`, `textHash`, scale and text helpers (src/core/index.ts) | Node: build tools and servers. It pulls in zod, so do not import it in a page bundle |
| `blindpanel/stats` | `dist/stats/index.js` | rank, Pearson and Spearman, ordinal and nominal Krippendorff's alpha, `landing`, `baselineAdjusted`, `bootstrapRho` | Both |
| `blindpanel/ui` | `dist/ui/index.js` | `mountSession`, `mountResults`, `bootStandalone` | Browser |
| `blindpanel/ui/style.css` | `dist/ui/style.css` | The rating UI styles, in `@layer blindpanel` | Browser |
| `blindpanel/viewers` | `dist/viewers/index.js` | `defineViewers`, `BpClipCompare`, `BpScrubber`, `loadTake`, `loadTakesIndex`, the `Take` types | Browser (importing it in Node is safe: `defineViewers` does nothing without `customElements`) |
| `blindpanel/viewers/schema` | `dist/viewers/schema.js` | The zod `Take` schema and `takeJsonSchema` | Node: a bench or a test that validates take files |
| `blindpanel/viewers/style.css` | `dist/viewers/style.css` | Viewer styles, in `@layer blindpanel` | Browser |
| `blindpanel/server` | `dist/server/index.js` | `createSubmitHandler`, `createTallyHandler`, `createKeepwarmHandler`, `flagsFor`, `memoryStore`, `fileStore`, `supabaseStore`, `tallyRows`, `today` | Server (Node APIs: `fileStore` imports `node:fs`) |
| bin `blindpanel` | `bin/blindpanel.mjs` -> `dist/cli/main.js` | The CLI | Node. `src/cli` is not an importable export |

I ran `import()` on each subpath (and `import.meta.resolve` on the two stylesheets) against the built `dist/`; all resolve.

What is not exported: `validateSubmission`, `buildSubmission`, `splitBlocks` and `withFirstBlock`. They sit in `src/core/payload.ts` and `src/core/order.ts` and are used internally and by tests. See Known gaps (h).

**Browser or server, by directory.** `src/core` is shared: compile-time files (`schema.ts`, `compile.ts`, `lock.ts`, `codes.ts`) run in Node; `order.ts`, `payload.ts`, `rng.ts`, `sha256.ts`, `scale.ts`, `text.ts`, `session-id.ts` run in both. The 15 modules a built page receives (plus `ui/style.css`) are listed by `browserModules()` (src/cli/site.ts:11): `core/{order,payload,rng,scale,session-id,sha256,text}.js`, `stats/{basic,krippendorff,landing}.js`, `ui/{app,dom,results,session,storage}.js`. `src/server` runs only on the server. `src/viewers` runs only in the browser, apart from `take.ts` (zod; Node).

Other things in the repo:

| Path | What |
|---|---|
| `schema/study.schema.json`, `schema/take.schema.json` | Generated JSON Schemas (editor autocomplete). Regenerate with `npm run build && npm run schema` (`scripts/schema.mjs`). Tests fail if stale (tests/compile.test.ts:33, tests/viewers-take.test.ts:62) |
| `sql/schema.sql` | The Supabase schema |
| `scripts/order_ref.py` | Stdlib-only Python reference for the order scheme. `python3 scripts/order_ref.py > tests/fixtures/order-vectors.json` regenerates the vectors the TypeScript is tested against |
| `scripts/serve.mjs` | Static server with range requests (video seeking), used by the viewer e2e and for looking at `examples/viewers` |
| `scripts/setup.mjs` | `npm run setup` and `npm run setup -- --ci` |
| `examples/synthetic` | Three one-second CC0 clips, runs offline. Also the template `blindpanel init` copies. `host/` is the reference host ([examples/synthetic/README.md](../../examples/synthetic/README.md)) |
| `examples/choice`, `examples/rating-kit` | Offline CC0 studies for choice scales and for the 0.5 keys. `choice` has no reference panel; `rating-kit` has one |
| `examples/stilldrawn` | A real study. Its media load from a remote host, so it needs the network |
| `examples/viewers` | Pages and takes for the viewer elements |
| `docs/` | Reference docs (config, order, blinding, deploy, hosted, viewers) |
| `LOG.md`, `STATUS.md`, `CHANGELOG.md`, `docs/superpowers/` | Project history. Not needed to run the kit |

## 4. Data shapes

### study.json (what the page may know)

Type `Study`, src/core/types.ts:2. Built at src/core/compile.ts:167-181. Keys: `blindpanel` (always 1), `id`, `instrument`, `text_sha256`, `seed`, `title`, `scales`, `questions`, `panels` (`code`, `image`, optional `display` copies), `parts` (`baseline`, `clips`, optional `practice`), `modes.public` (`submit`, `tally`, `min_crowd_n`), `endpoints` (`submit`, `tally`, `reveal`), `privacy`, and `single_reference` only when the reference panel is one rater. `parts.clips.items` is a list of `{ code, video, reference }` with `group` only when the study uses groups, first block or captions. The `seed` is public on purpose: the browser needs it to derive the order. Schema for the YAML that produces it: `schema/study.schema.json`; field reference: [docs/config.md](../config.md).

### reveal.json (what only the reveal may show)

Type `Reveal`, src/core/types.ts:90. `items` maps each clip code to `{ label, meta, link? }`. `reference` holds `raters`, `ratings` (per question: raters by items, in study order, `null` where missing), `metrics`, optional `published_alpha`, `caveats`, `attribution`. It is a static file. The page never requests it before completion; anyone who types the URL can read it ([docs/blinding.md](../blinding.md)).

### study.lock.json

`{ "instrument": "<string>", "text_sha256": "<hex>" }`, written beside `study.yaml` (src/cli/load.ts, `lockPath`). The hash covers scales, each question's `id`, `part`, `text`, `direction`, `notes`, `intro_notes` and `scale`, the part intros, `watch_note`, captions and practice (src/core/lock.ts:27-52). It does not cover a question's `short` name, `privacy`, `clip_seconds`, `session_size`, `extend`, `extend_size`, `repeats`, `grouped`, `first_block`, items, the seed, `modes` or `endpoints`. Those are design, not wording. I checked this by adding a clip to a copy of the synthetic study: the hash did not change.

### The submission payload

Type `Submission`, src/core/types.ts:118. Built by `buildSubmission` (src/core/payload.ts:19), checked by `validateSubmission` (src/core/payload.ts:67). Example, produced by the kit's own functions in a scratch run:

```json
{ "format": "blindpanel/1", "study": "synthetic", "instrument": "1",
  "session": "<random v4 UUID>",
  "order":   { "baseline": ["pw8bmg"], "clips": ["c580jm", "cjjptg"] },
  "answers": { "baseline": { "pw8bmg": { "drawing": 4 } },
               "clips":    { "c580jm": { "look": 3, "same": 5 }, "cjjptg": { "look": 2, "same": 2 } } },
  "delivery": { "autoplay": true, "keyboard": false, "duration_s": 120, "ui": "blindpanel@0.6.0" } }
```

The server answers 400 unless: `format` is `blindpanel/1`; `study` and `instrument` equal the live study's; `session` is a v4 UUID; `order.clips` equals the first k blocks of the order derived from that session, for some k (so a visitor who stops after block one or two is fine); answers cover exactly the ordered items and questions; every answer is an integer from 1 to the scale's maximum; `delivery` has two booleans, `duration_s` from 0 to 86400, and a short `ui` string. Unknown fields are dropped: the value is rebuilt. Other statuses: 405 not POST, 403 submissions closed or origin not listed, 415 not JSON, 413 over 16 KiB, 409 duplicate, 429 cap, 503 store failed (src/server/handlers.ts). The fields and what each reveals are in [TELEMETRY.md](TELEMETRY.md) section 2.

A stored row (`Row`, src/server/stores/types.ts:4) is that payload minus `format`, plus `flags` and `received_day`.

### The take JSON (viewers only)

One JSON file per generated clip, read by `<bp-clip-compare>` and `<bp-scrubber>`. It has nothing to do with study.json or the store. Required: `format` (1), `take_id`, `clip_url`, `fps`, `frames`. Everything else is optional and may be null (engine, model, measures, `drawing_url`, `series`, credits). Unknown keys pass through.

- Authority: the zod schema, src/viewers/take.ts:16 (`Take`), exported from `blindpanel/viewers/schema`.
- Generated JSON Schema: `schema/take.schema.json`.
- What the page uses: a hand-written reader, `checkTake` (src/viewers/check.ts:19), so a page that plays takes never loads zod. tests/viewers-take.test.ts keeps the two in step.
- Types for TypeScript: `Take`, `SeriesPoint`, `TakesIndex` from `blindpanel/viewers`.
- Format and element reference: [docs/viewers.md](../viewers.md).

## 5. CLI commands

Source: `src/cli/main.ts`. Run `node bin/blindpanel.mjs --help` (or `npx blindpanel` once installed). Exit codes: 0 success; 1 a `verify` check failed or an unexpected error; 2 a usage error (a bad flag, a missing file, `lock` refusing). The `--help` text does not list `--host` or `--out` on `dev`; both exist.

| Command | Reads | Writes | Notes |
|---|---|---|---|
| `init <dir>` | `examples/synthetic` inside the installed package | A copy in `<dir>` | Refuses if `<dir>/study.yaml` exists (main.ts:57) |
| `validate <study.yaml>` | The YAML, banned-terms file, reference files | Nothing | Prints `ok: <id>, N clips, N panels, N questions`. Runs the full compile, so a missing reference file fails here |
| `build <study.yaml> [--out dir]` | As above, plus local media | The site folder; default `.blindpanel/build/<id>` | **Deletes the output folder first** (src/cli/site.ts:59). Never point `--out` at a folder with other files |
| `lock <study.yaml> [--force]` | The YAML | `study.lock.json` | Refuses (exit 2) when the wording changed but `instrument` did not. `--force` overrides, meant for a typo fix before any rating |
| `verify <study.yaml> [--dist dir] [--media] [--instrument page.html]` | YAML, lock, local media; with `--dist` every file in the built site; with `--media` every remote media URL (network) | Nothing | Exit 1 if any check fails. Checks: lock, items and references, orders (drawable, deterministic, blocks, groups), banned terms in URLs and `study.json`, then with `--dist` banned terms, secrets and outside URLs in the built files (`reveal.json` is exempt), then media hashes. `--instrument` compares the wording with a saved HTML page |
| `dev <study.yaml> [--port 5173] [--store memory\|file] [--data dir] [--lan] [--host h] [--out dir]` | As `build` | The built site; with `--store file`, `<data>/<study id>.jsonl` (default `.blindpanel/data`) | Builds, then serves the page with `/api/submit` and `/api/tally`. Any `--store` value other than `file` means memory (main.ts:101). `--lan` and `--host` cannot be combined. Not for production |
| `export <study.yaml> --out dir [--store file\|supabase] [--data dir]` | The store | `ratings-V0001.json`... and `ratings.csv` in `dir` | Default store is `file`, read from `.blindpanel/data` in the current folder. Session UUIDs are not exported |
| `report <study.yaml> [--store file\|supabase] [--data dir]` | The store | Prints text | Counts unflagged rows on the current instrument only (src/cli/data.ts:72) |

`--store supabase` reads `SUPABASE_URL` and `SUPABASE_SECRET_KEY` from the environment (src/cli/data.ts:13-23) and fails with a usage error if either is missing.

I ran each command above on a scratch copy and saw the outputs the checklist quotes. I did not run `--lan` or `lock --force`.

## 6. Stores and the SQL schema

The `Store` interface (src/server/stores/types.ts:28): `insert(row)` returns `"ok"`, `"duplicate"` or `"cap"`; `tally(study, minN)`; `rows(study)`; `ping()`.

| Store | Where | Caps | Use |
|---|---|---|---|
| `memoryStore(caps?)` (src/server/stores/memory.ts) | Process memory, gone on exit | `dailyCap` 500, `totalCap` 20,000, counted over every study in the store | Dev, tests, the reference host |
| `fileStore({ dir?, ...caps })` (src/server/stores/file.ts) | `<dir>/<study>.jsonl`, default `.blindpanel/data`; writes are serialised inside one process only | Same, counted over every `.jsonl` file in `dir` | Local sittings. Do not point two processes at one folder |
| `supabaseStore({ url, key, schema? })` (src/server/stores/supabase.ts) | Supabase PostgREST over plain `fetch`; schema `blindpanel`; the secret key goes in the `apikey` header only | In the database (below) | Production |

`createSubmitHandler` takes no caps option: for Supabase the caps live in SQL; for the memory and file stores you pass them to the store.

### sql/schema.sql in summary

Safe to run again (`create ... if not exists`, `create or replace`, `on conflict do nothing`, `drop trigger if exists`). Because of that, re-running does not change a constraint on an existing table or reset a changed cap.

- **`blindpanel.submissions`** (lines 14-26): `id`, `study` (checked against `^[a-z0-9][a-z0-9-]{0,62}$`), `instrument` (1 to 32 characters), `session` uuid, `item_order` jsonb (under 4096 bytes), `answers` jsonb (under 8192), `delivery` jsonb (under 1024), `flags` text[] (only `straightline` and `too_fast`), `received_day` date, `unique (study, session)`.
- **`blindpanel.settings`** (34-40): `daily_cap` 500 and `total_cap` 20000.
- **`blindpanel.enforce_caps()`** (42-69), a `before insert` row trigger, `security definer`: takes an advisory lock, overwrites `received_day` with `current_date` (the client never chooses the day), then raises SQLSTATE `PT429` (HTTP 429 through PostgREST) past the daily cap, then past the total cap. Both caps count every study.
- **`blindpanel.tally(p_study, p_min_n)`** (75-121), `security invoker`, `stable`: counts unflagged rows of one study; mirrors `tallyRows` (src/server/stores/tally.ts); tests/sql.test.ts:97 and :119 check they agree.
- **Row-level security** is enabled and forced on both tables, with no policies (126-129). All privileges are revoked from `public`, `anon`, `authenticated` and `service_role` (131-135). Then only `service_role` gets: `usage` on the schema, `select` and `insert` on `submissions`, `execute` on `tally` (137-139). There is no update, no delete, and no read of `settings`.
- Then `notify pgrst, 'reload schema'` (141).

The reasons (append-only, nothing personal, caps) are in [DESIGN-INTENT.md](DESIGN-INTENT.md) sections 4 to 6 and [TELEMETRY.md](TELEMETRY.md) sections 3 to 5.

Size limits to know about. The handler refuses a body over 16 KiB (src/server/handlers.ts:23). The table refuses `answers` of 8192 bytes or more. I measured the stored size in PGlite with nine-character question ids: 100 clips with 2 questions each is 7,048 bytes (accepted); 100 clips with 4 questions is 11,848 (refused). A refused insert is a check violation, which `supabaseStore` throws as a plain error, so the handler answers 503, not 400. Raising a limit on a live table needs an `ALTER TABLE`; I did not test one.

## 7. Tests and CI

All commands are in [INTEGRATION-CHECKLIST.md](INTEGRATION-CHECKLIST.md) section B. Counts below are from my run on 18 December 2026.

### Unit tests (Vitest)

`npm test` runs `vitest run` over `tests/**/*.test.ts` in Node, 20 s timeout (vitest.config.ts). A file that starts with `// @vitest-environment jsdom` runs in jsdom. Result: **48 files, 516 tests, all passed** (3.2 s). `npm run typecheck` (`tsc --noEmit`, covers `src`, `tests`, `e2e`) also passed.

What pins what:

| Area | Files |
|---|---|
| Order scheme against the Python reference vectors | tests/order.test.ts, groups.test.ts, first-block.test.ts, blocks-order.test.ts, with tests/fixtures/order-vectors.json |
| Published numbers: alpha and rho to 1e-12 | tests/goldens.test.ts (uses `examples/stilldrawn/reference`), stats.test.ts, nominal-alpha.test.ts |
| Wording lock and its stability | tests/v01-compat.test.ts, motion-bench-pin.test.ts, codes-text-lock.test.ts, captions.test.ts |
| Schema, compile, codes, repeats, practice, groups | tests/compile.test.ts (also checks `schema/study.schema.json` is fresh), repeats.test.ts, practice.test.ts, extend-blocks.test.ts, scale.test.ts |
| Submit, tally, flags, keep-warm, stores | tests/server.test.ts, payload.test.ts, flags.test.ts, tally.test.ts, supabase-store.test.ts (mocked `fetch`) |
| SQL in a real Postgres (PGlite, with the three Supabase roles recreated) | tests/sql.test.ts |
| CLI against the built `dist/` (run `npm run build` first) | tests/cli.test.ts, cli-choice.test.ts, cli-groups.test.ts, cli-repeats.test.ts, dev-lan.test.ts |
| The rating UI in jsdom | tests/ui-session*.test.ts, ui-results*.test.ts, single-reference*.test.ts, review-fixes.test.ts |
| Plain-http (LAN) pages: SHA-256 fallback | tests/insecure-context.test.ts, ui-session-insecure.test.ts |
| Viewers | tests/viewers-*.test.ts |
| Examples compile | tests/choice-example.test.ts, rating-kit-example.test.ts |
| `UI_VERSION` equals `package.json` version | tests/payload.test.ts:130 |

### End-to-end tests (Playwright)

Config: `playwright.config.ts`. Specs: `e2e/*.spec.ts`; helpers in `e2e/helpers.ts` (console must stay clean; axe checks WCAG 2.0 to 2.2 A and AA tags and fails on serious or critical issues; no horizontal overflow; screenshots go to `test-results/screens/`).

The **four default projects** are the same specs at two sizes and two colour schemes: `1440-light`, `1440-dark`, `390-light`, `390-dark` (390 is mobile with touch). They match `synthetic`, `choice`, `kit`, `host`, `viewers` and `viewers-seek` specs. A fifth project, **`webkit-seek`** (Desktop Safari), runs only `viewers-seek.spec.ts`, because frame-accurate seeking differs by engine.

Result: **144 passed** (25.5 s): 35 tests in each of the four default projects plus 4 in `webkit-seek`. Per project: `synthetic` 9, `viewers` 17, `viewers-seek` 4, `choice` 2, `kit` 2, `host` 1.

`BP_STILLDRAWN=1` changes the `testMatch` to every spec, which adds `stilldrawn.spec.ts` and a sixth web server on port 5311 for the StillDrawn example. It needs the network, because that study's media are remote. With it, `--list` shows 148 tests. I listed them and did not run them.

Web servers the config starts (each only if its port is free when `CI` is unset; always fresh when `CI` is set, so the ports must be free):

| Port | Serves |
|---|---|
| 5310 | `dev` on `examples/synthetic` |
| 5311 | `dev` on `examples/stilldrawn` (only with `BP_STILLDRAWN`) |
| 5312 | `dev` on `examples/choice` |
| 5313 | `dev` on `examples/rating-kit` |
| 5314 | `scripts/serve.mjs .` for the viewer pages |
| 5315 | the reference host (`examples/synthetic/host/server.mjs`) over a fresh build |

`e2e/host.spec.ts` is the reference host's guard: it mounts, rates, checks that `reveal.json` is not requested early and that the opt-in reaches the API, with axe and console checks.

### CI (.github/workflows)

- `ci.yml`, on every push and pull request: Node 24, `npm ci`, `typecheck`, `build`, `npm test`, install Chromium and WebKit, `npm run e2e`. A second job runs gitleaks over the full history.
- `clean-clone.yml`: clones into an empty folder and runs `npm run setup -- --ci` on Ubuntu and macOS with Node 22 and 24. This is the proof of the "clone and run one command" promise.
- `release.yml`, on a `v*` tag: build, test, `npm pack`, attach the tarball and SHA256SUMS to a release. Steps: [docs/RELEASING.md](../RELEASING.md). The release step also needs `UI_VERSION` in src/core/payload.ts:6 edited by hand to match the new version, or tests/payload.test.ts:130 fails; `CITATION.cff` also carries the version and no test checks it.

## 8. Known gaps

Findings from a reader of the code. Each was checked against the file on 18 December 2026 and holds. Nothing here is fixed. Items (a) to (g) came from an earlier review of the code; (h) onward were found while writing this pack.

**a. The viewers gate hover on `(hover: hover)` only.** The rating UI puts every `:hover` rule under `(hover: hover) and (pointer: fine)` (src/ui/style.css:245, :313). `src/viewers/style.css:191` uses `@media (hover: hover)` alone, and the rating UI's own comment says why that is not enough: a tap leaves a touch screen "hovering" (src/ui/style.css:243-244). A touch device can therefore keep a hover fill on a viewer button. I read this in the CSS and did not reproduce it on a device. The only test, e2e/synthetic.spec.ts:191-212, walks the stylesheets of the synthetic rating page and accepts any rule under `/\(hover:\s*hover\)/`. That page does not load the viewer stylesheet, and the pattern would accept a gate without `pointer: fine` anyway.

**b. The public tally mixes instruments.** `blindpanel.tally()` selects rows by `study` and empty `flags` only (sql/schema.sql:81-84). The TypeScript `tallyRows` does the same (src/server/stores/tally.ts:6). After a wording bump, the tally counts answers to the old and new wording together. `report` keeps only rows whose instrument equals the study's current one (src/cli/data.ts:72), so the two disagree.

**c. The order of checks differs between stores.** In SQL the `before insert` trigger runs before the unique constraint, and checks the daily cap before the total cap. A duplicate session at the cap gets 429. I confirmed this in PGlite: a duplicate under the cap gave `23505` (409 to the page), the same duplicate at the cap gave `PT429`. In the memory and file stores `capCheck` (src/server/stores/memory.ts:4-9) checks the duplicate first (409), then the total cap, then the daily cap. For a new session both stores answer 429 whichever cap is hit; only the duplicate case differs.

**d. The day is UTC in the handler and the database's time zone in SQL.** `today()` is `new Date().toISOString().slice(0, 10)` (src/server/handlers.ts:10), which is the UTC date. SQL uses `current_date` (sql/schema.sql:24, :53), which follows the database session's time zone setting. It only matters if that setting is not UTC, and I did not check what Supabase sets by default. With `supabaseStore` the handler's value is not sent at all (src/server/stores/supabase.ts:36); the database's day is stored. So the two days can differ between a file or memory run and a Supabase run.

**e. Keep-warm runs a tally instead of `ping()`.** `createKeepwarmHandler` calls `store.tally(study, 1_000_000)` (src/server/handlers.ts:76). `Store.ping()` exists and is implemented in all three stores, but nothing in `src/` or `tests/` calls it. The Supabase `ping()` calls `tally("keepwarm", 1)` (src/server/stores/supabase.ts:58-60). The handler's version scans the named study's rows; the unused one scans none.

**f. `blindpanel export` is not a clean analysis set.** It writes every row, including flagged ones and rows from every instrument, and it leaves out `delivery` and `received_day` (src/cli/data.ts:43-68). A flagged row carries its flags in the JSON and in the CSV's `flags` column, so you can filter, but nothing filters for you. TELEMETRY.md section 7 says the same.

**g. With autoplay on, `delivery.autoplay` also tells you about reduced motion.** `autoplay` is true only when the study's `video.autoplay` is `unless_reduced_motion` and the browser does not ask for reduced motion (src/ui/session.ts:88). In such a study, `false` therefore means the visitor asked for reduced motion. It is stored and exported in `delivery`. TELEMETRY.md section 2 (line 34) already records this; it is repeated here because it is a privacy-relevant side channel.

**h. `validateSubmission` is named in the docs but cannot be imported.** [docs/hosted.md](../hosted.md) tells a host to use `validateSubmission(study, body)`. It is not exported from any subpath: grep of `src/*/index.ts` finds nothing, and the `import()` check in section 3 does not list it. A host that follows hosted.md has to copy the function or add an export. Same for `buildSubmission`.

**i. The total cap has no test.** tests/sql.test.ts:90 and tests/server.test.ts:68 cover the daily cap only. I confirmed in PGlite that the total cap also raises `PT429`, but no test in the repo does.

**j. `blindpanel dev --store supabase` silently uses memory.** `dev` accepts any `--store` string and treats everything except `file` as memory (src/cli/main.ts:101). `export` and `report` do accept `supabase`.

**k. `init` copies stale paths.** `blindpanel init <dir>` copies `examples/synthetic` as is. Its `study.yaml` still has `# yaml-language-server: $schema=../../schema/study.schema.json`, which points nowhere outside this repo. Its `README.md` still tells you to run `npx blindpanel dev examples/synthetic/study.yaml`. The copied `host/server.mjs` imports `blindpanel/server`, so it fails with `ERR_MODULE_NOT_FOUND` unless `blindpanel` is installed in that folder or a parent. I saw all three on a scratch copy; it works after `npm install` of the packed tarball.

**l. The API handlers send no CORS headers.** `createSubmitHandler` answers any method but POST with 405, including the browser's preflight `OPTIONS`, and no handler adds `access-control-*` headers (src/server/handlers.ts:25). So the page and the API must share an origin, or a proxy must make them look like one. The `allowedOrigins` check compares the `Origin` header, which a browser also sends on a same-origin POST.

**m. Database limits sit close to a big study.** See the size limits in section 6: about 100 clips by 2 questions is near the 8192-byte `answers` check, and a refused insert shows up as 503.

**n. `verify`'s order check can give a false alarm on a tiny study.** `orders differ across sessions` draws orders for three fixed sample session ids (src/cli/verify.ts:104) and fails if all three match. With three clips there are six orders, so about one seed in 36 fails although the study is fine; with more clips it becomes vanishingly rare. Found in the cold pickup (PICKUP-LOG.md); the checklist's step D8 says to pick another seed.
