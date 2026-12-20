# study.yaml reference

The schema is `schema/study.schema.json` (generated from `src/core/schema.ts`; a test fails if it is stale). Start a file with

```yaml
# yaml-language-server: $schema=../../schema/study.schema.json
```

and an editor with the YAML language server will complete and check it. `examples/synthetic/study.yaml` is a complete small study; `blindpanel init <dir>` copies it.

## Top level

| Key | Required | Meaning |
|---|---|---|
| `blindpanel` | yes | always `1` |
| `id` | yes | lower-case letters, digits and `-`; names the study in URLs, the database and exports |
| `title` | yes | shown as the page heading |
| `instrument` | yes | the wording's version. Change it whenever any wording changes, then run `blindpanel lock` |
| `privacy` | no | the privacy note shown on the intro and beside the opt-in (a sensible default exists) |
| `media` | yes | `base`: an `https://` URL, or a folder next to `study.yaml` (copied into the build). `origins`: the origins media may load from |
| `blinding` | yes | `seed` (4–64 characters), `banned_terms_file` (one term per line; `/regex/flags` lines are regular expressions; never shipped) |
| `scales` | yes | named scales. `kind: ordinal` (the default): `labels`, exactly five strings. `kind: choice`: `labels`, 2–12 unordered options. See "Scales" below |
| `questions` | yes | see below |
| `parts` | yes | `baseline` (optional) and `clips` |
| `items` | yes | `panels` (reference stills) and `clips` |
| `reference` | no | the reference panel, for "where you land" |
| `modes.public` | no | `submit` and `tally` (both default true), `min_crowd_n` (default 5) |
| `endpoints` | no | `submit` (`/api/submit`), `tally` (`/api/tally`), `reveal` (`reveal.json`) |

## Wording

Every rater-facing string supports `**bold**` and nothing else. HTML fails validation, so wording can never inject markup. The instrument lock covers question text, `direction`, `notes`, `intro_notes`, the scales, the part intros and `watch_note`. A question's `short` name (used in results headings) is not part of the instrument.

## Questions

```yaml
- id: register            # the key in reference ratings files and exports
  short: Still looks hand-drawn
  part: clips             # or baseline (asked about each still, before its clips)
  text: Does this clip still look like a hand-drawn black-and-white ink picture, all the way through?
  direction: 5 = yes, completely · 1 = no, not at all
  notes: [shown with the question on every screen]
  intro_notes: [shown only in the introduction]
  scale: register
```

A question on a `choice` scale must not set `direction`.

## Scales

```yaml
scales:
  register:                  # ordinal (the default): five points, 1 = low … 5 = high
    labels: [No, Mostly not, Half and half, Mostly, Yes]
  reacts:
    kind: choice             # nominal: 2–12 options, answered 1…n in the order listed
    labels: [The light, A sound, Another shape, Nothing in particular]
```

| | `ordinal` | `choice` |
|---|---|---|
| Labels | exactly 5 | 2 to 12, no two the same |
| Answer | 1…5 | 1…n |
| `direction` on the question | allowed | refused (the options have no order) |
| Page | five radios in a row, keys 1–5 | n radios in a grid, keys 1–9 and 0 (the first ten) |
| Statistics | ρ, bias, ordinal α, "where you land" | nominal α in `report`; nothing in "where you land" |
| `straightline` flag | yes | no |
| Reference ratings | values outside 1…5 read as missing | values outside 1…n read as missing |

The JSON Schema allows 2–12 labels for either kind; `blindpanel validate` (and `build`) refuse an ordinal scale that does not have five. The instrument lock covers a choice scale's kind and options; an ordinal scale hashes exactly as it did in 0.1.

## Parts

```yaml
parts:
  baseline:
    intro: ["First, the **still drawings** on their own."]
  clips:
    intro: ["Each screen shows an original still (left) and a clip made from it (right)."]
    watch_note: Watch the whole five seconds before answering.
    clip_seconds: 5          # used to flag implausibly fast sessions
    session_size: 8          # clips per session
    extend: true             # offer the rest after the session
    extend_size: 9           # optional: the rest in blocks of 9 (see "Blocks and a stratified first block")
    video: { loop: true, autoplay: unless_reduced_motion }   # or never
```

Before each block of clips, the visitor rates the stills those clips were made from (if they have not rated them yet).

### Repeats (attention checks)

```yaml
parts:
  clips:
    session_size: 57         # the clips plus the repeats
    extend: false            # required with repeats
    repeats:
      min_gap: 5             # a repeat sits at least 5 places after its original
      items:
        - { of: clip-07, position: 30 }
        - { of: clip-31, position: 52 }
```

The visitor answers a repeat like any clip; its answer is stored under the repeat's own code. Nothing on the page says a clip is repeated, but `study.json` lists the repeats: each repeat's code, its original's code and its position. The browser needs them to derive the order, and a repeat's video address is its original's file, so anyone who reads `study.json` can tell which clips come twice. `blindpanel export` writes a repeat's answers as rows of their own, keyed `<ref>#repeat`. The results page, `blindpanel report` and `verify`'s reference-ratings check count the original clips only. The instrument lock does not cover repeats: they are design, not wording, so adding them keeps the wording hash.

### Groups (takes shown back to back)

```yaml
parts:
  clips:
    grouped: true            # each group's clips back to back
items:
  clips:
    - { id: take-1, reference: shot-a, file: take-1.mp4, label: Model A, group: shot-a }
    - { id: take-2, reference: shot-a, file: take-2.mp4, label: Model B, group: shot-a }
    - { id: take-3, reference: shot-b, file: take-3.mp4, label: Model A, group: shot-b }
```

With `grouped: true`, every clip needs a `group` (letters, digits, `.`, `_` or `-`), and the visitor sees the clips of one group one after another. The order of the groups, and of the clips inside each, is seeded per visitor ([order.md](order.md), "Groups"). A `group` without `grouped: true` is refused, and so are repeats in a grouped study. Group labels ship in `study.json`, so a group label must not name a model; `verify`'s banned-term scan covers them. Grouping does not change the wording hash.

### Blocks and a stratified first block

```yaml
parts:
  clips:
    session_size: 9          # with first_block: the number of distinct groups
    extend: true
    extend_size: 9           # the rest in blocks of 9, the last may be shorter
    first_block: { stratify_by: group }
    captions:
      shot-a: One line for every clip of shot-a, shown on its screens.
      shot-b: …
items:
  clips:
    - { id: take-1, reference: shot-a, file: take-1.mp4, label: Model A, group: shot-a }
```

| Key | Needs | Refused when |
|---|---|---|
| `extend_size` (integer ≥ 1) | `extend: true` | `extend` is false, or the value is not a whole number from 1 |
| `first_block` | a `group` on every clip | any clip lacks a `group`; with `repeats`; with `grouped`; `session_size` is not the number of distinct groups |
| `captions` | every group used by a clip or practice item has a caption | a group has no caption; a caption names a group no clip or practice item uses |

Without `extend_size`, extending offers the rest of the order as one block, as before. With it, each block has its own end screen offering "See where you land" (which submits only the finished blocks) or "Rate N more" (N is the next block's size). The order and the blocks are in [order.md](order.md), "Sessions and blocks" and "Stratified first block".

`group` is allowed on a clip without `grouped` when `first_block` or `captions` uses it; otherwise it is still refused, because nothing would read it. Group labels, captions and practice clips are served in `study.json`, so none may name a model ([blinding.md](blinding.md)).

A caption is one line of wording, shown on each clip screen (and practice screen) of its group, below the watch note, with `**bold**` as elsewhere. It is inside the instrument lock, hashed as a map: changing a caption fails `blindpanel verify` until `instrument` is bumped and `blindpanel lock` is run. A study without captions hashes as before.

`first_block` and `extend_size` are order design, like `grouped` and `repeats`: they are not wording, so they are outside the instrument hash and changing them does not fail `verify` against the lock. A registered study should therefore also record the sha256 of its built `study.json`, which carries them.

### Marks (optional ticks, never scored)

```yaml
parts:
  clips:
    marks_heading: Marks, not scored      # optional; this is the default
    marks:                                # 1 to 6
      - { id: snap-slight, label: "Snap at start or end: slight" }
      - { id: snap-big, label: "Snap at start or end: big" }
      - { id: standout, label: Standout }
      - { id: poor, label: Poor }
```

Marks are checkboxes under a scored clip's questions, for a rater's own notes ("flag this one"). They are not answers: nothing waits on them, they are not on stills or in practice, and they never touch a score, a flag, the tally, the statistics, the reference ratings or `verify`'s coverage check. Ticking nothing is normal.

| Key | Rule | Refused when |
|---|---|---|
| `marks` | 1–6 items of `{id, label}`; `label` 1–200 characters, `**bold**` as elsewhere | none, or more than six; a duplicate `id`; an `id` that is also a question id (baseline questions included) |
| `marks_heading` | optional, 1–120 characters | there are no `marks` |

`id` follows the question id pattern. The marks and the heading are served in `study.json` (compile fills the default heading), so, like captions, they name no model. They are inside the instrument lock, in the order given: changing a label, the order or the heading fails `blindpanel verify` until `instrument` is bumped and `blindpanel lock` is run. A study without marks hashes as before.

A submission carries only what was ticked: `marks: { clips: { <clip code>: [<mark id>, …] } }`. Codes must be in the submission's order, ids declared and not repeated; empty lists are dropped, and when none is left `marks` is left out. A study without marks refuses a submission that has a `marks` key. The format stays `blindpanel/1`. The store keeps `marks` on the row only when present (Supabase: a `marks jsonb not null default '{}'` column, see [deploy.md](deploy.md)), and `blindpanel export` writes each visitor's marks in their `ratings-V….json` (`marks`, by the clip's `ref`) and in `marks.csv`; `ratings.csv` is unchanged.

When a study offers marks and keeps the default `privacy` line, compile serves a version that adds "any marks you ticked", because the opt-in sends them. A `privacy` line you write yourself is served as written, so say there that marks are sent.

The Supabase column holds at most 4 KB of marks per submission (`pg_column_size(marks) < 4096`, sql/schema.sql); the validator checks only the whole 16 KB body. Short ids keep a full session far below that (four ids of about ten characters ticked on every one of 18 clips comes to about 1 KB), but long ids across many clips can pass validation and then be refused by the database, so keep mark ids short.

### Practice

```yaml
parts:
  practice:
    intro: ["A **practice** round first. Nothing you answer is saved."]
items:
  practice:
    - { id: warm-up-1, reference: shot-a, file: warm-up-1.mp4, sha256: …, group: shot-a }
```

Practice clips are a part of their own. They are shown after the study intro and before the first scored block, in study order, each screen marked "Practice", with the clip questions (and the group's caption, if it has one). `reference` names a panel in `items.panels`; `sha256` is required; `group` is only for choosing a caption. A practice `id` may not equal a clip or panel id, and `items.practice` and `parts.practice` go together.

- A practice item has its own opaque code (an `x` and five characters, a namespace clip codes never use), and its media are copied as `media/<code>.<ext>` like a clip's. It is listed in `study.json` under `parts.practice`, never in `parts.clips.items`, so no participant order contains it and the server refuses a payload that names one.
- Practice answers are kept in memory only: not in `localStorage`, not in `getState()`, not in the `complete` event or the submission, not in an export or `reveal.json`. Practice time is left out of `duration_s`.
- A reload partway through practice starts practice again. Once practice is done, the saved progress carries a `practice_done` flag and a reload resumes at the clips. A study without practice saves exactly what it did before.
- The lock covers `parts.practice.intro`, and each practice item's `sha256` and `group`, only when practice is present.

### An open-data sentence

There is no key for it. Put the sentence in `parts.clips.intro`, which is shown on the first screen, before any rated clip (practice included) and is inside the lock, and repeat it in `privacy`, which is shown with the intro and beside the opt-in button where the answers are sent.

## Items

```yaml
items:
  panels:
    - { id: cu-line-3, ref: p07, file: cu-line-3.png, sha256: … }
  clips:
    - id: cu-line-3_campush_h3     # never shown before the reveal
      ref: c01                     # its key in the reference ratings files
      reference: cu-line-3         # the panel shown beside it
      file: clip.mp4               # optional for remote media: defaults to <code>.mp4
      sha256: …                    # checked by verify (local files, or remote with --media)
      label: H3                    # revealed after the session
      meta: { by: "MiniMax, via fal", motion: camera push }
      link: https://…              # optional, revealed with the label
```

Every item gets a seeded opaque code (`c` or `p` plus five characters). The page, `study.json`, local media file names and remote media URLs (by default) use only the codes. For remote media, upload each file under `<code>.<ext>`. To find the codes, build the study: `study.json` lists every code with its URL.

### Display copies of stills

Large stills load slowly. A panel can list smaller copies for the page to show:

```yaml
    - id: cu-line-3
      sha256: …                    # the original: what the reference panel rated
      display:
        - { width: 640, sha256: … }    # remote default: <code>-w640.webp
        - { width: 1344, sha256: … }   # the still's own width, as WebP
```

The page offers them as a `srcset` (narrowest first) and lets the browser pick one for the screen. The original stays the `src`, so a browser that can't use the set still shows it. Local media need a `file` for each copy. `verify --media` fetches and hash-checks every copy, like any other media.

If the reference panel rated the originals, say on your page that visitors see copies. StillDrawn's example does: its copies are lossy WebP.

## Reference panel

```yaml
reference:
  ratings: reference/            # ratings-<RATER>.json files
  author_slot: AARON             # gets the "leave out the author" switch
  metrics: reference/metrics.json
  attribution: …
```

A ratings file has the shape StillDrawn used, which `blindpanel export` also writes:

```json
{"rater": "R2", "ratings": [{"clip": "c01", "register": 4, "sameness": 2}],
 "baseline": [{"panel": "p05", "hand_drawn": 1}]}
```

`metrics.json` holds `{alpha?, caveats?, metrics: [{id, label, worse, values: {<ref>: number|null}, published?: {<question>: {rho, ci95, n}}}]}`.
