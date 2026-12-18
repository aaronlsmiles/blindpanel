# examples/synthetic

A complete small study that runs offline: two stills, three one-second clips and made-up reference ratings. Everything here is CC0. CI runs it, and `blindpanel init <dir>` copies it as a starting point.

## Files

| Path | What it is |
|---|---|
| `study.yaml` | The study: scales, questions, parts, items and the reference panel. Its wording is hashed into `study.lock.json`, so edit it deliberately. |
| `study.lock.json` | The instrument and a hash of everything a rater reads, written by `blindpanel lock`. The seed and the items are not in it. |
| `banned-terms.txt` | Names that must not reach the page before the reveal. `blindpanel verify` fails if one does. |
| `media/` | Two stills (`panel-*.png`) and three clips (`*.mp4`). `make.sh` regenerates them with ffmpeg. |
| `reference/` | Made-up ratings (`ratings-S1.json` to `S3`) and per-clip metrics, which the results page compares the visitor with. |
| `host/index.html` | A host page: an ordinary page of its own that mounts the kit's session and results (`mountSession`, `mountResults`). |
| `host/server.mjs` | A small Node server for that page, built on the kit's `blindpanel/server` handlers. |
| `LICENSE` | CC0 1.0. |

## Run the standalone page

The kit's own page, served with `/api/submit` and `/api/tally` over a store that is forgotten on exit:

```sh
npx blindpanel dev examples/synthetic/study.yaml
```

## Run the host page

The host page imports `mountSession` and `mountResults` from `blindpanel/ui`, as an app would. It needs the study built to files first, and then a server that also provides the API:

```sh
npx blindpanel build examples/synthetic/study.yaml --out .blindpanel/host-site
node examples/synthetic/host/server.mjs .blindpanel/host-site 5315
```

Open http://localhost:5315/. The page loads `study.json`, mounts the session, and after the last clip fetches `reveal.json` and mounts the results. Its "Add my ratings to the public tally" button posts to the API.

## Where the API comes from

The kit ships the server parts as web-standard `Request` to `Response` functions: `createSubmitHandler` and `createTallyHandler`, exported from `blindpanel/server`. `blindpanel dev` wires them to `/api/submit` and `/api/tally` for you. `host/server.mjs` does the same by hand over `memoryStore()`, which is what you would replace with your own routes and a real store (`docs/deploy.md`). Nothing is kept after the server stops.

If you copy this folder with `blindpanel init`, `host/` comes with it; it works wherever `blindpanel` is installed.
