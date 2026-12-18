# Integration checklist

Steps an outside team runs, in order. Each step has what to do, what you should see, and what to do if you do not. Where I ran a step myself on 18 December 2026, the output shown is what I saw. Where I could not (a live Supabase project, `npm ci`, the StillDrawn e2e), the step says so.

Read [ARCHITECTURE.md](ARCHITECTURE.md) first for the parts and file names used here. The reasons behind the rules are in [DESIGN-INTENT.md](DESIGN-INTENT.md); read its first section before you change anything.

Commands assume you are at the repository root and use `node bin/blindpanel.mjs`. If you installed the package, write `npx blindpanel` instead.

## A. Prerequisites

1. **Node 22 or later.** `node --version`. `package.json` says `"engines": { "node": ">=22" }`, and `scripts/setup.mjs` stops with a message below 22. CI tests 22 and 24; I ran 26.13.1. *If it is older:* install a newer Node. Nothing else works.
2. **npm and git.** Both ship with a normal Node and git install.
3. **What needs the network.**
   - `npm ci` or `npm install` (the npm registry).
   - `npx playwright install chromium webkit` (browser downloads). On a bare Linux machine add `--with-deps` for system libraries; CI does (.github/workflows/ci.yml).
   - `BP_STILLDRAWN=1` end-to-end tests, and `blindpanel dev examples/stilldrawn/study.yaml`: that study's media load from a remote host.
   - `blindpanel verify --media` on any study with remote media.
   - Supabase, when you deploy.
4. **What works offline after install:** unit tests, the default end-to-end tests, `build` and `verify` without `--media`, `dev`, and the `synthetic`, `choice` and `rating-kit` examples.
5. **Optional tools.** `ffmpeg` only to regenerate the synthetic example's media (`examples/synthetic/media/make.sh`). `python3` only to regenerate the order test vectors (`scripts/order_ref.py`). You need neither for a normal run.
6. **For production:** a Supabase project (or another store you write yourself against the `Store` interface, src/server/stores/types.ts), and a host that runs `Request` to `Response` functions (docs/deploy.md uses Vercel).

## B. Clone, install, build, test

Expected today: **unit 48 files, 516 tests; end-to-end 144 passed.**

1. **Clone and install.**
   ```bash
   git clone <repo-url> blindpanel && cd blindpanel
   npm ci --no-audit --no-fund
   ```
   *See:* a package install with no errors. (I did not run `npm ci` here: `node_modules` was already present. I did run `npm install` of the packed tarball into an empty project, and it added `blindpanel`, `yaml` and `zod`.) *If it fails:* check Node (A1), then the network.
2. **Build.** `npm run build`
   *See:* only the two lines `> tsc -p tsconfig.build.json && node scripts/copy-assets.mjs`, exit 0, and a `dist/` folder with `cli core server stats ui viewers`. *If it prints type errors:* your Node or TypeScript install is off; TypeScript is pinned in `package.json`.
   `dist/` is git-ignored. Rebuild after every pull. The CLI and tests/cli.test.ts run from `dist/`, so a stale `dist/` gives confusing results.
3. **Typecheck (optional).** `npm run typecheck`. *See:* no output, exit 0.
4. **Unit tests.** `npm test`
   *See (my run, 3.2 s):*
   ```
    Test Files  48 passed (48)
         Tests  516 passed (516)
   ```
   *If tests/cli.test.ts fails:* you skipped step 2. *If the order, golden or SQL tests fail:* stop and read the failure. Those pin published numbers and the privacy rules, and are not flaky ([ARCHITECTURE.md](ARCHITECTURE.md) section 7).
5. **Browsers for the end-to-end tests.** `npx playwright install chromium webkit`. *See:* downloads, or "already installed". WebKit is needed only for the `webkit-seek` project.
6. **Check the ports are free.** The end-to-end config uses 5310 to 5315.
   ```bash
   lsof -nP -iTCP:5310-5315 -sTCP:LISTEN
   ```
   *See:* no output (the command exits 1). *If something is listed:* find out what it is. Stop it only if you started it. With `CI` unset the config lets Playwright reuse a server it finds on those ports, which can run the tests against a stale build. With `CI` set it never reuses one (`reuseExistingServer: !process.env.CI` in playwright.config.ts), so a busy port stops the run.
7. **End-to-end tests.** `CI=1 npx playwright test`
   *See (my run, 25.5 s):*
   ```
   Running 144 tests using 5 workers
     144 passed (25.5s)
   ```
   *If a test fails:* open `test-results/` (traces and screenshots; `test-results/screens/` holds the page images). A failure in `host.spec.ts` or `synthetic.spec.ts` after you changed CSS or wording is usually the point of the test.
   - 144 is 35 tests in each of four projects (`1440-light`, `1440-dark`, `390-light`, `390-dark`) plus 4 in `webkit-seek`.
   - `BP_STILLDRAWN=1 CI=1 npx playwright test` adds the StillDrawn spec (needs the network, port 5311 too). I listed it (148 tests) but did not run it.
8. **One command instead of steps 1 to 7.** `npm run setup -- --ci` installs, builds, verifies three examples, runs both test suites and installs browsers (scripts/setup.mjs). `npm run setup` (without `--ci`) does the same up to the verifies, then serves the synthetic study at http://localhost:5173. I ran the pieces, not the script end to end.
9. **Look at it.** `node bin/blindpanel.mjs dev examples/synthetic/study.yaml`, then open http://localhost:5173/. *See:* "A three-clip test study", an intro, a Start button. Stop with Ctrl+C. The store is memory, so rows are forgotten on exit.

## C. Run the reference host, then embed the panel in your own page

The reference host is `examples/synthetic/host/`: `index.html` (an ordinary page that mounts the kit) and `server.mjs` (a small Node server over the kit's handlers). `e2e/host.spec.ts` guards it.

1. **Build the study to a folder.**
   ```bash
   node bin/blindpanel.mjs build examples/synthetic/study.yaml --out .blindpanel/host-site
   ```
   *See:* `built synthetic -> <absolute path>`. The folder holds `index.html`, `study.json`, `reveal.json`, `media/`, `blindpanel/`. (`--out` is deleted and recreated each time.)
2. **Start the host.**
   ```bash
   node examples/synthetic/host/server.mjs .blindpanel/host-site 5315
   ```
   *See:* `host page: http://localhost:5315/  (study from <path>)`. *If port 5315 is busy* (the end-to-end suite uses it), pass another port: the server allows only its own port as an origin. *If you see* `ERR_MODULE_NOT_FOUND ... 'blindpanel'`: the script imports `blindpanel/server` and must run inside a folder where the package is installed (the repo itself, or a project that ran `npm install <tarball>`; see step 2a).
2a. **Run a host from your own folder, outside the repo.** In the repo, `npm pack` writes `blindpanel-0.6.0.tgz`. In your own project folder:
   ```bash
   npm init -y
   npm install <path to>/blindpanel-0.6.0.tgz
   cp -r node_modules/blindpanel/examples/synthetic/host my-site
   npx blindpanel build node_modules/blindpanel/examples/synthetic/study.yaml --out site-build
   node my-site/server.mjs site-build 5420
   ```
   *See:* `host page: http://localhost:5420/`. `my-site/server.mjs` now finds `blindpanel/server` in your `node_modules`, and serves the kit's `dist/` at `/kit/` from there. Edit `my-site/index.html` into your own page; for your own study, build your `study.yaml` instead (section D).
3. **Rate and opt in.** Open http://localhost:5315/. Start, answer every screen, "See where you land", then "Add my ratings to the public tally". *See:* "Added. Thank you." Take at least five seconds (for this study): a session whose duration rounds to 0 is flagged `too_fast` and is stored but not counted (src/server/flags.ts:16; duration is rounded to 10 s, src/core/payload.ts:31). With the same answer to every question it is flagged `straightline`.
4. **Check the API from a terminal.**
   ```bash
   curl -s http://localhost:5315/api/tally
   ```
   *See:* `{"study":"synthetic","n_sessions":1,"items":{}}` (`items` stays empty until `min_crowd_n` answers per cell; the synthetic study sets 2).
   ```bash
   curl -s -X POST -H 'content-type: application/json' -H 'origin: http://evil.example' -d '{}' http://localhost:5315/api/submit
   ```
   *See:* `{"ok":false,"error":"origin not allowed"}` (HTTP 403).
5. **Read `host/index.html`.** It does five things, and your page must do the same:
   1. Declares `@layer reset, blindpanel;` before the kit's stylesheet, so a reset cannot beat the kit (docs/deploy.md section 3).
   2. Loads `blindpanel/ui/style.css`, and maps `blindpanel/ui` to the built module with an import map (a bundler does this for you).
   3. Fetches `study.json` and calls `mountSession(container, study)`.
   4. In `session.on("complete", ...)`, fetches `reveal.json` (the only time it does), calls `session.destroy()`, then `mountResults(container, { study, reveal, submission, onSubmit, loadTally })`.
   5. `onSubmit` POSTs the submission to `study.endpoints.submit`. `loadTally({ fresh })` GETs `study.endpoints.tally`, adding `?fresh=<random uuid>` when `fresh` is true.
6. **Start your own page from this.** The same blank page is a file: `cp docs/handover/blank-page.html <your folder>/index.html`. For a script that drives a full session and the opt-in in a browser, start from `e2e/host.spec.ts`. A blank page that works (I ran exactly this against the packed package and completed a session and an opt-in with no console errors; `reveal.json` was not requested until the end):
   ```html
   <!doctype html>
   <html lang="en">
   <head>
   <meta charset="utf-8">
   <meta name="viewport" content="width=device-width, initial-scale=1">
   <title>My page</title>
   <link rel="stylesheet" href="/kit/ui/style.css">
   <script type="importmap">{ "imports": { "blindpanel/ui": "/kit/ui/index.js" } }</script>
   </head>
   <body>
   <h1>My page</h1>
   <div id="panel"></div>
   <script type="module">
     import { mountSession, mountResults } from "blindpanel/ui";
     const panel = document.getElementById("panel");
     const study = await (await fetch("study.json")).json();
     const session = mountSession(panel, study);
     session.on("complete", async ({ submission }) => {
       const reveal = await (await fetch(study.endpoints.reveal)).json();
       session.destroy();
       mountResults(panel, {
         study, reveal, submission,
         onSubmit: async () => {
           const r = await fetch(study.endpoints.submit, {
             method: "POST",
             headers: { "content-type": "application/json" },
             body: JSON.stringify(submission),
           });
           return { ok: r.ok, status: r.status };
         },
         loadTally: async ({ fresh }) => {
           const r = await fetch(study.endpoints.tally + (fresh ? `?fresh=${crypto.randomUUID()}` : ""));
           if (!r.ok) throw new Error(String(r.status));
           return r.json();
         },
       });
     });
   </script>
   </body>
   </html>
   ```
   With a bundler, replace the import map and the `<link>` with `import { mountSession, mountResults } from "blindpanel/ui"; import "blindpanel/ui/style.css";`.
7. **What your server must provide.**
   - `/kit/` must serve the whole `dist/` folder, not only `dist/ui/`. `dist/ui/index.js` imports `../core/...` and `../stats/...` by relative path. (With a bundler this is automatic.)
   - `study.json`, `reveal.json` and `media/` are fetched relative to the page's URL. Serve the build folder's files next to your page, as the host does. Or build with an absolute `media.base` URL so media do not depend on the page's path.
   - **The API and the page must share an origin.** The handlers add no CORS headers and answer a preflight `OPTIONS` with 405 (src/server/handlers.ts:25). Put a proxy in front if they are on different hosts.
   - `allowedOrigins` must list the page's origin exactly (scheme, host, port; no trailing slash). The host server lists `http://localhost:<port>` and `http://127.0.0.1:<port>`.
   - The server must use the same `study.json` the page does. It recomputes each visitor's order from it, and a different file gives 400 "order.clips does not match the order derived from the session".
   - Do not serve `reveal.json` to a visitor before they finish unless you accept the limit in [docs/blinding.md](../blinding.md).
8. **A host that gates raters per participant** (invited panels, no tally) is a recipe in [docs/hosted.md](../hosted.md), not a mode of the kit. It tells you to use `validateSubmission` and `derivedSession`; only the second is exported (see ARCHITECTURE.md, Known gaps h).

## D. Your own study

Do this in a folder of your own, not inside `examples/`. The commands below are run from the repo root, as `node bin/blindpanel.mjs ...`. From your own project, after installing the tarball (C2a), the same commands are `npx blindpanel ...`.

**One path for your own study and your own page:** `init` the study here (D1 to D8), then run your page from your own folder as in C2a, pointing its server at your study's build folder instead of the synthetic one.

1. **Start from the template.** `node bin/blindpanel.mjs init my-study`
   *See:* `Started a study in my-study...`. It refuses if `my-study/study.yaml` exists. The copy includes `host/`, `media/`, `reference/` and a `README.md` that describes the example, not your study. Then make the copy yours: change `id`, `title` and `blinding.seed` in `study.yaml` (and `instrument` if you like), replace the example's media, items and `reference/`, and run `lock` again (D6), because the copied `study.lock.json` is the example's. Change the first line of `study.yaml`, which points at `../../schema/study.schema.json`, to wherever the schema is for you (`node_modules/blindpanel/schema/study.schema.json` if installed).
2. **Edit `my-study/study.yaml`.** The field reference is [docs/config.md](../config.md). The ones you must set: `id` (lower case, digits, `-`), `title`, `instrument`, `media.base`, `blinding.seed` (4 to 64 characters; **changing it changes every code and every order**), `blinding.banned_terms_file`, `scales`, `questions`, `parts`, `items`. `reference` is optional (`examples/choice` has none).
3. **Put the media in place.**
   - Local: files under `media/` (`media.base: ./media/`), each item's `file`, and its `sha256` (`shasum -a 256 file` on macOS, `sha256sum file` on Linux). The build copies them as `media/<code>.<ext>`.
   - Remote: `media.base: https://...` and `media.origins: [https://<that host>]`. Leave `file` out and upload each file as `<code>.mp4` (clips) or `<code>.png` (stills). To list the codes, build once and run `node -e "const s=JSON.parse(require('fs').readFileSync('.blindpanel/build/<id>/study.json'));console.log(s.parts.clips.items.map(i=>i.video).join('\n'))"`. If you set `file`, that name becomes part of the public URL, so it must name no model. I built a remote-base copy and saw URLs of the form `https://<base>/c580jm.mp4`.
4. **Write the banned terms.** One term per line in the file named by `blinding.banned_terms_file`; `#` starts a comment; `/regex/flags` is a regular expression (no `i` means case-sensitive). Include every model, vendor and product name, in every spelling that could appear in a file name, URL or header.
5. **Validate.** `node bin/blindpanel.mjs validate my-study/study.yaml`
   *See:* `ok: <id>, N clips, N panels, N questions`. *If not:* each problem is listed as `path: message`. The common ones: an ordinal scale without exactly five labels; `session_size` larger than the clip count; a missing reference file.
6. **Lock the wording.** `node bin/blindpanel.mjs lock my-study/study.yaml`
   *See:* `locked <id> instrument <x> (<12 hex>...)`, and a new `my-study/study.lock.json`. Commit it.
7. **Build.** `node bin/blindpanel.mjs build my-study/study.yaml`
   *See:* `built <id> -> .../.blindpanel/build/<id>`.
8. **Verify.** `node bin/blindpanel.mjs verify my-study/study.yaml --dist .blindpanel/build/<id>`
   *See:* a list of `✓` lines and `all N checks passed` (26 for the synthetic example with `--dist`; 21 without it). *If a line shows `✗`:* the detail in brackets says which file or term. Fix the cause. Do not delete the check or the banned term. **One false alarm:** `orders differ across sessions` compares the orders of three fixed sample sessions (src/cli/verify.ts:104). On a study with only three or four clips, an unlucky `blinding.seed` can give all three the same order (about 1 seed in 36 with three clips). Pick another seed before anyone rates; the study is not at fault (ARCHITECTURE.md, Known gaps n).
9. **Try it, with a store you can read back.**
   ```bash
   node bin/blindpanel.mjs dev my-study/study.yaml --store file --data ./data
   ```
   Rate a full session in the browser, wait a few seconds, opt in. Then in another terminal:
   ```bash
   node bin/blindpanel.mjs export my-study/study.yaml --out ./exp --data ./data
   node bin/blindpanel.mjs report my-study/study.yaml --data ./data
   ```
   *See:* `exported 1 submission(s) to ./exp`, `ratings-V0001.json`, `ratings.csv`, and a text report. `dev` with no `--store file` keeps rows in memory, so `export` would find nothing.

## E. Deploy

I could not run this section against a live Supabase project. The SQL runs in a real Postgres in `tests/sql.test.ts`, and the store's HTTP calls run against a mock in `tests/supabase-store.test.ts`. Treat the Supabase menu names as a pointer: docs/deploy.md wrote them, and the vendor may have renamed them.

1. **Create the database.** In a Supabase project's SQL editor, paste and run all of `sql/schema.sql`. It is safe to run again. *See:* no errors.
2. **Expose the schema.** Add `blindpanel` to the project's exposed schemas (docs/deploy.md: Settings, API, Exposed schemas). *If you skip it:* every call returns 404.
3. **Keep the keys apart.** From the project, take the URL and a **secret** key (`sb_secret_...`). They go only into your server's environment (`SUPABASE_URL`, `SUPABASE_SECRET_KEY`), never into the page or the repository. `verify --dist` fails if a string like `sb_secret_...` or a `.env` file is in the build. `.env*` files are git-ignored. If a key ever lands in a page, a log or a chat, rotate it.
4. **Add the three functions.** From docs/deploy.md (Vercel shape; any `Request` to `Response` host works):
   ```ts
   // api/submit.ts
   import { createSubmitHandler, supabaseStore } from "blindpanel/server";
   import study from "../public/study.json" with { type: "json" };
   const store = supabaseStore({ url: process.env.SUPABASE_URL!, key: process.env.SUPABASE_SECRET_KEY! });
   export const POST = createSubmitHandler({ study, store, allowedOrigins: ["https://your.site"] });
   ```
   `createTallyHandler({ study, store })` serves `GET /api/tally` with `cache-control: public, s-maxage=300`. `createKeepwarmHandler({ store, secret: process.env.CRON_SECRET, study: study.id })` serves the keep-warm call. The `study` must be the same `study.json` you deploy as a static file (C7).
5. **Set `allowedOrigins`.** Every origin that will serve the page, exactly as a browser writes it: `https://your.site`, plus `https://www.your.site` if both are live, plus any preview address you test on. A wrong list gives 403 "origin not allowed".
6. **Deploy the page.** Either deploy the folder `build` wrote as static files, or mount the panel in your app (section C). Run `build` once and deploy that one output to both the page and the functions.
7. **Schedule the keep-warm call.** A free Supabase project pauses after a week without activity (docs/deploy.md). Call `GET /api/keepwarm` once a day with the header `Authorization: Bearer <CRON_SECRET>`. docs/deploy.md uses a daily Vercel cron; the repo has no scheduler config, so set that up in your host.
8. **Check the live API.**
   ```bash
   curl -s https://your.site/api/tally
   curl -s -X POST -H 'content-type: application/json' -H 'origin: https://wrong.example' -d '{}' https://your.site/api/submit
   curl -s -X POST -H 'content-type: application/json' -H 'origin: https://your.site' -d '{}' https://your.site/api/submit
   curl -s -o /dev/null -w '%{http_code}\n' https://your.site/api/keepwarm
   curl -s -H "Authorization: Bearer $CRON_SECRET" https://your.site/api/keepwarm
   ```
   *See, in order:* `{"study":"<id>","n_sessions":0,"items":{}}`; `{"ok":false,"error":"origin not allowed"}`; `{"ok":false,"error":"format must be blindpanel/1"}`; `401`; `{"ok":true}`. (The same handlers gave me these answers locally; only the keep-warm and Supabase paths are unrun.) Without a secret configured the keep-warm call answers 500. *If the tally gives 503 "unavailable":* the schema is not exposed (step 2), the URL or key is wrong, or the project is paused.
9. **Theming** is in F6.

## F. Common changes

Each recipe lists the files to touch, the commands to re-run, and what proves it. "Repo tests" are the kit's own tests that pin the mechanism; "your check" is what you run on your own study. I ran each recipe on a scratch copy of the synthetic study.

### F1. Change a question's wording (the instrument bump)

1. Edit the wording in `study.yaml`: a question's `text`, `direction`, `notes` or `intro_notes`, a scale's `labels`, a part's `intro`, `watch_note` or a caption.
2. **In the same edit, change `instrument`** (for example `"1"` to `"2"`; letters, digits, `.`, `_`, `-`, up to 32 characters).
3. `node bin/blindpanel.mjs lock study.yaml`
4. `node bin/blindpanel.mjs build study.yaml`, then `verify study.yaml --dist <build dir>`, then redeploy the page **and** the functions together. Locally, restart the host server too: `host/server.mjs` reads `study.json` once, at start (examples/synthetic/host/server.mjs:16), and would refuse the new instrument's submissions until restarted.

*Why `verify` fails otherwise.* `study.lock.json` holds a hash of everything a rater reads. Answers to different wording cannot be pooled, so the lock turns a quiet edit into a failed check:
- Wording edited, `instrument` unchanged: `✗ wording matches study.lock.json  (the wording changed but `instrument` did not: bump it, then run `blindpanel lock`)`. And `lock` itself refuses: `the wording changed but instrument is still 1. Bump instrument in study.yaml (or pass --force for a typo fix before any rating).` (exit 2).
- `instrument` bumped, not locked: two failures, `wording matches` ("the instrument was bumped: run `blindpanel lock`") and `instrument matches study.lock.json (lock says 1)`.
- `lock --force` is for a typo fix before anyone has rated. After ratings exist, bump.

*What a bump does to a live study.* Visitors' saved progress is keyed by instrument (src/ui/session.ts:85), so they start fresh. A page loaded before the redeploy gets 400 "instrument has changed; reload the page" on opt-in. Old rows keep their old instrument. `report` counts only the current one; the public tally and `export` do not (Known gaps b and f).

A question's `short` name is not in the lock, so changing it needs no bump.

*Repo tests:* tests/cli.test.ts:67 (wording change without a bump), tests/v01-compat.test.ts and tests/motion-bench-pin.test.ts (pinned hashes), tests/codes-text-lock.test.ts, tests/captions.test.ts. *Your check:* `verify` passes.

### F2. Add a question

1. In `study.yaml` add to `questions`: `id`, `part` (`clips`, or `baseline` if the study has a `parts.baseline`), `text`, `scale` (an existing scale name), and `direction` for an ordinal scale. Add a `short` name so results headings read well.
2. If the study has a `reference` panel, add the new question's key to every rating in each `reference/ratings-*.json` (clip questions in `ratings`, baseline questions in `baseline`). Otherwise `verify` fails: `✗ reference ratings cover every question  (no ratings for smooth (check each item's ref))`. Or remove the `reference` block.
3. Bump `instrument` (a new question changes the lock hash), then `lock`, `validate`, `verify`, `build`, redeploy.
4. Nothing changes in the database: `answers` is JSON and `tally()` is generic. But the stored size is bounded: see ARCHITECTURE.md section 6. About 100 clips by 2 questions is near the 8,192-byte limit, and a refused insert shows as HTTP 503.

Visitors on an old page cannot opt in after the redeploy: the server needs answers to exactly the current questions (src/core/payload.ts:48-58).

*Repo tests:* tests/payload.test.ts (answers must match the questions), tests/compile.test.ts, tests/cli.test.ts. *Your check:* a full session, an opt-in, then `report` lists the new question.

### F3. Add a choice scale

1. Add under `scales`:
   ```yaml
   react:
     kind: choice
     labels: [The light, A sound, Nothing in particular]
   ```
   2 to 12 labels, no two the same (ignoring case and bold markers). An ordinal scale must have exactly five.
2. Add a question with `scale: react` and **no `direction`** (the schema refuses it).
3. Reference ratings, if any: whole numbers 1 to the number of options. Anything else reads as missing.
4. Bump `instrument`, `lock`, `verify`, `build`, redeploy.

The page shows radios in a grid, keys 1 to 9 and 0 (the tenth); the eleventh and twelfth are clicked. "Where you land" shows nothing for a choice question; `report` prints nominal alpha. Choice questions are never flagged for straightlining. A database made before 0.2 needs `sql/schema.sql` run again, or `tally()` drops options 6 to 12. The limit of 12 lives in two places that must change together: src/core/schema.ts:77 and sql/schema.sql:95-96.

*Repo tests:* tests/choice-example.test.ts, ui-session-choice.test.ts, tally.test.ts, sql.test.ts:119, cli-choice.test.ts, nominal-alpha.test.ts, e2e/choice.spec.ts. *Your check:* `validate` passes, and a session shows your options.

### F4. Add a banned term

1. Append one line to the file named by `blinding.banned_terms_file`. Plain text is matched without regard to case anywhere it appears. `/pattern/flags` is a regular expression with its own flags.
2. Rebuild and verify: `build`, then `verify study.yaml --dist <build dir>`.

No lock change and no bump: the terms are build-time only and are never shipped (I checked: the hash is unchanged). The scan covers media URLs, all of `study.json`, every built file name and file body except `reveal.json`, and with `--media` the response headers of remote files. A hit looks like `✗ no banned term in study.json  (line drawing)`. Fix it by renaming the item, label, file or wording, not by removing the term. The scan does not look inside media bytes (embedded provenance, [docs/blinding.md](../blinding.md)).

Every time you add a model to the study, add its name here first.

*Repo tests:* tests/cli.test.ts:97 (a model name in a media URL), :62 (`reveal.json` is the declared exemption), :103 (`--media` headers). *Your check:* `verify` passes, and the spot check in G3.

### F5. Change a cap

The caps are 500 submissions a day and 20,000 in total, counted over every study in the database (sql/schema.sql:34-40, :56-61).

- **Supabase:** in the SQL editor, as the project owner:
  ```sql
  update blindpanel.settings set value = 1000 where key = 'daily_cap';  -- or 'total_cap'
  ```
  Re-running `sql/schema.sql` does not reset a changed value (`on conflict do nothing`). The kit's own key cannot read or write `settings` (tests/sql.test.ts:60). Do not drop the trigger to lift a cap: raise the number.
- **Memory or file store:** pass `{ dailyCap, totalCap }` to `memoryStore(...)` or `fileStore({ dir, dailyCap, totalCap })` in your server code. `blindpanel dev` has no flags for them.
- **Request size:** `createSubmitHandler({ ..., maxBytes })`, default 16 KiB.

Past the cap the handler answers 429 and the page says "The tally isn't taking more ratings today. Your results here are unaffected." (src/ui/results.ts:274).

*Repo tests:* tests/sql.test.ts:90 (daily cap, PT429), tests/server.test.ts:68 (429 from the stores). The total cap has no test (Known gaps i); I confirmed it raises `PT429` in PGlite. *Your check:* set a cap to 1, submit twice, expect 200 then 429, then set it back. I did not run that against live Supabase.

### F6. Theme the panel

Only your page's CSS changes. The kit's rules sit in `@layer blindpanel`, so any **unlayered** rule of yours wins without `!important`.

1. Set tokens on `.bp` in unlayered CSS:
   ```css
   .bp { --bp-ink: #111; --bp-paper: #fafaf7; --bp-accent: #0a6; --bp-font: "Your Font", system-ui, sans-serif; }
   ```
   Tokens (src/ui/style.css:5-19): `--bp-paper`, `--bp-ground`, `--bp-raised`, `--bp-ink`, `--bp-muted`, `--bp-faint`, `--bp-line`, `--bp-control`, `--bp-context`, `--bp-accent`, `--bp-accent-line`, `--bp-on-accent`, `--bp-radius`, `--bp-font`, `--bp-gap`, `--bp-ease`. The viewers read the same tokens (src/viewers/style.css).
2. Put your own resets in a layer declared **before** the kit's, and leave your theme unlayered: `@layer reset, blindpanel;` first in the page. An unlayered reset such as `button { color: inherit }` beats the kit and can make Start and Next unreadable (docs/deploy.md section 3).
3. Dark mode: the kit switches under `prefers-color-scheme: dark` unless `<html data-theme="light">`, and `data-theme="dark"` forces it. An unlayered `.bp { ... }` of yours wins in both. If you set light values only, set dark ones too, under your own `@media (prefers-color-scheme: dark)` or `[data-theme]` rule.
4. The kit does not style `html` or `body`, so the page background is yours. The standalone page sets one itself (src/cli/site.ts, `indexHtml`).

*What proves it.* No repo test checks that a colour token wins. The layer behaviour is covered by e2e/synthetic.spec.ts:136 (a host font and layered reset) and :178 (a host list reset). I checked the colour case once in Chromium in dark mode: the default `--bp-ink` was `#ecebe6`, and after adding an unlayered `.bp { --bp-ink: rgb(255, 0, 0); }` the panel's text colour was red. *Your check:* look at the intro, a question screen, the end screen and the results at 1440 and 390 px, light and dark. If you changed `--bp-ink`, `--bp-paper` or `--bp-accent`, run the same axe check as e2e/helpers.ts (`expectAccessible`) on your page: it fails on serious or critical contrast problems.

### F7. Add a clip

1. Put the file in your media folder (local) or upload it as `<code>.mp4` (remote; build to find the code, D3).
2. Hash it: `shasum -a 256 media/new.mp4`.
3. Add under `items.clips`:
   ```yaml
   - id: take-9_model-x          # never shown before the reveal
     ref: c09                    # its key in the reference ratings files (defaults to id)
     reference: some-panel-id    # the panel shown beside it
     file: new.mp4
     sha256: <hash>
     label: Model X              # shown after the session
     meta: { motion: drift }
   ```
   With `grouped`, `first_block` or `captions`, also set `group`.
4. Add the new model's name to the banned-terms file (F4).
5. If the study has a `reference` panel, add the clip's `ref` to the reference ratings (and `metrics.json` if you use it). With no ratings for it, `verify` fails: `✗ every clip has reference ratings  (1 clip(s) without any)`.
6. `session_size` may not exceed the number of clips (unless the study uses repeats).
7. `validate`, `verify`, `build`, redeploy page and functions together.

No bump and no re-lock: items are outside the lock (I checked: the hash was unchanged). Existing clips keep their codes, because a code comes from the seed and the id alone. But **every visitor's order changes**, because the shuffle now has one more item. A visitor with the old page open gets 400 "order.clips does not match the order derived from the session" when they opt in (src/core/payload.ts:77-82; read from the code, not run). Add clips between sittings. For a registered study, record the sha256 of the built `study.json`: order design is outside the lock (docs/config.md, "Blocks and a stratified first block").

*Repo tests:* tests/compile.test.ts, tests/cli.test.ts (a changed media file; a clip without reference ratings). *Your check:* `verify` passes, and `verify --media` for remote files.

## G. Before you ship

1. **Verify everything, with remote media.**
   ```bash
   node bin/blindpanel.mjs build study.yaml
   node bin/blindpanel.mjs verify study.yaml --dist .blindpanel/build/<id> --media
   ```
   *See:* every line `✓`, including `✓ all N remote media reachable, unaltered, and silent in their headers`, and `all N checks passed` (exit 0). Passing remote files are not listed one by one. *If a media check fails:* the detail says `HTTP <status>`, `sha256 differs`, `header names a model: ...` or `fetch failed` (the host is unreachable or the name is wrong). A header that names a model means the file host stores a model name in its metadata: change how you upload.
2. **Run the whole test suite once more** (B4 and B7), on the commit you will deploy.
3. **Spot-check for leaks, independently of `verify`.** Use a real model name, not a code:
   ```bash
   grep -rIli '<a model name>' .blindpanel/build/<id> --exclude=reveal.json   # expect no output
   grep -rIli '<a model name>' .blindpanel/build/<id>                          # expect reveal.json
   find .blindpanel/build/<id> -iname '*<a model name>*'                       # expect no output
   ```
   The second command proves the first can find something. In the browser's network panel, load the page and rate: `reveal.json` must not be requested until you press "See where you land", and no request may go to a host other than yours and the media host. The API's tally response is keyed by codes only: `curl -s https://your.site/api/tally`.
4. **Submit one session by hand on the deployed page.** Take your time (a few seconds per clip, more than half the total clip time) and vary your answers, or the row is flagged `too_fast` or `straightline` and left out of the tally (src/server/flags.ts). Press "Add my ratings to the public tally". *See:* "Added. Thank you." *If you see* "The tally isn't taking more ratings today": a cap is reached (F5). *If the button reports a failure:* look at the status the page shows, then section E, step 8 (403 origin, 400 order or instrument, 503 store).
5. **Read it back from the database.**
   ```bash
   SUPABASE_URL=... SUPABASE_SECRET_KEY=... node bin/blindpanel.mjs report study.yaml --store supabase
   ```
   Put the two values in your environment through your secret manager's run command, not on a shell line you will save. *See:* a header with the title, study id and instrument, then `N submissions; N unflagged on the current instrument; N left out`. Your test row should be among the submissions. Without the two variables the command stops with `set SUPABASE_URL and SUPABASE_SECRET_KEY`. `export --store supabase --out ./exp` writes the files for analysis.
6. **Clean up the test row if you need to.** The kit's key cannot delete (append-only). As the project owner, in the SQL editor: `delete from blindpanel.submissions where session = '<the id>'`. Your browser holds the id in `localStorage` under `blindpanel:<study id>:<instrument>`. Otherwise leave it: it counts toward the caps and the tally. I did not run this against a live project.
7. **Tell the raters what the page cannot hide.** Read [docs/blinding.md](../blinding.md) ("Not covered") and [TELEMETRY.md](TELEMETRY.md) once, and make sure what you say to participants matches what the kit stores.
