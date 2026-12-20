# blindpanel handover pack

For a developer on an outside engineering team who is taking over blindpanel, the MIT-licensed kit for blinded human rating of generated video, with no access to its author. You should be comfortable with TypeScript, npm and a browser's dev tools. You do not need to know Supabase or Playwright beforehand.

Facts in the pack are checked against version 0.6.0 of the code, as of 18 December 2026. "I" in the pack is the AI coding agent that wrote and checked it for the author on that day, reporting what it ran. If a claim and the code disagree, the code wins: tell the next person.

Version 0.7.0 (20 December 2026) added marks: optional, unscored tick boxes under a clip's questions. The pack was not re-checked line by line for 0.7.0, so line numbers stay as of 0.6.0. What marks send and store is in [TELEMETRY.md](TELEMETRY.md); the rest is in CHANGELOG.md (0.7.0) and docs/config.md ("Marks").

## Reading order

1. This page.
2. [ARCHITECTURE.md](ARCHITECTURE.md): what the parts are, how data flows, every export and CLI command, the SQL, the tests, and a list of known gaps.
3. [INTEGRATION-CHECKLIST.md](INTEGRATION-CHECKLIST.md): numbered steps to clone, test, embed, deploy and change a study, with what you should see at each step.
4. [DESIGN-INTENT.md](DESIGN-INTENT.md): the rules that look arbitrary but are not, and what breaks if you undo them.
5. [TELEMETRY.md](TELEMETRY.md): exactly what is sent, stored and counted.
6. PICKUP-LOG.md: the record of a cold pickup test of this pack.

Cold pickup: two fresh AI agents (Claude Sonnet 5.5, medium effort), each given only this pack and a clean clone, set the kit up, embedded the panel in a blank page of their own and made the F1 wording change in about 2 minutes each, with no blocking stall; the six minor ones are fixed. Details and times: [PICKUP-LOG.md](PICKUP-LOG.md).

The kit's own reference docs are one level up: [config](../config.md), [order](../order.md), [blinding](../blinding.md), [deploy](../deploy.md), [hosted](../hosted.md), [viewers](../viewers.md). The pack lives in the git repository and is not in the npm tarball.

## The reference host

`examples/synthetic/host/` is a plain page that mounts the rating panel with `mountSession` and `mountResults`, plus a small Node server over the kit's handlers ([examples/synthetic/README.md](../../examples/synthetic/README.md)). Copy it when you embed the panel in your own page. `e2e/host.spec.ts` keeps it working. Checklist section C walks through it.

## How long it should take

These are estimates, except where the checklist gives a measured time. Clone, install, build and run both test suites: about 15 minutes (the unit tests took 3 seconds and the end-to-end tests 26 seconds on the machine that wrote the pack; install and browser downloads depend on your network). Run the reference host and embed the panel in a blank page: 30 to 45 minutes. A first study of your own: one to two hours. Database and functions on Supabase and a host: one to two hours. A first full pass is about one working day.

## If you read nothing else

A model's name must never reach the page before the visitor finishes: only `reveal.json` may name one, and `blindpanel verify --dist <build>` fails the build if anything else does. Any change to what a rater reads needs a new `instrument` and `blindpanel lock`, or answers to different wording get pooled without anyone noticing. The database is append-only with row-level security forced and no policies, and the kit stores nothing personal: no IP address, cookie, user agent or time of day. Do not weaken any of these to make a test pass. After every change run `npm run build`, `npm test` and `CI=1 npx playwright test`; before every deploy run `verify` with `--dist` and `--media`.
