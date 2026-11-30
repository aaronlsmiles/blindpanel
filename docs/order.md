# Visitor order

Every participant sees the clips, and the baseline panels, in an order derived from three strings: the study's `blinding.seed`, the part (`clips` or `baseline`) and the participant's session id (a random UUID made in the browser).

1. `key = "<seed>:<part>:<participant>"`, encoded as UTF-8.
2. `digest = SHA-256(key)`. The first 16 bytes, read as four little-endian unsigned 32-bit integers, are the state of a [xoshiro128**](https://prng.di.unimi.it/) generator. An all-zero state becomes `[1, 0, 0, 0]`.
3. `below(n) = floor(next() × n / 2³²)` (multiply-shift; the bias is at most n / 2³², negligible for studies of this size).
4. Fisher–Yates from the top: for `i` from `n − 1` down to `1`, `j = below(i + 1)`, swap `i` and `j`.

`scripts/order_ref.py` implements the same scheme with the Python standard library and prints the vectors that `tests/order.test.ts` checks against. Anyone can recompute a participant's order from the session id stored with their submission. The server does exactly that: it rejects a submission whose order differs from the derived one.

## Sessions and blocks

`parts.clips.session_size` clips make a session. When `extend: true`, a visitor who finishes can carry on to the remaining clips. Before each block, the visitor rates the reference panels of that block's clips that they have not rated yet, in the participant's seeded baseline order. So the baseline always comes before the clips it anchors.

The block rule, on the participant's order (however it was drawn):

1. The first block is the first `session_size` codes.
2. With `extend: true` and no `extend_size`, the rest of the order is one second block.
3. With `extend_size: k`, the rest is cut into blocks of `k` codes in order; the last may be shorter. The extension is served from the same seeded order, with no further stratification.

Each block ends in its own end screen, which offers the results ("See where you land", submitting only the finished blocks) and, while clips remain, the next block. The server derives the same blocks from the session id and accepts an `order.clips` equal to the first `k` blocks laid end to end, for any `k`; it refuses a submission that stops inside a block.

## Recorded orders are data

A reference panel's own orders (for StillDrawn, the six raters' orders from August 2026) were made by an earlier scheme. They are recorded data, not something this scheme reproduces.

## Repeats

A study may show some clips twice, as attention checks (`parts.clips.repeats` in `study.yaml`). Each repeat has its own item, with the seeded code of the id `<clip id>#repeat`, and shows its original's clip beside its original's still. A study with repeats is one block (`extend: false`), and `session_size` is the clips plus the repeats.

1. Shuffle the original codes from `key = "<seed>:clips:<participant>"`, as above.
2. Insert each repeat's code at its 1-based `position`, lowest position first.
3. If any repeat now sits fewer than `min_gap` places after its original, or before it, start again from step 1 with the key `"<key>:1"`, then `"<key>:2"`, and so on (at most 10,000 attempts; then the study is refused).

The schema refuses a layout that this search could miss. Sort the repeats by position. The k-th (from 0) has s_k usable places: the positions at or before its own minus `min_gap` that no other repeat takes. One draw then succeeds with probability P = Π (s_k − k) / (n − k), where n is the number of original clips (`repeatPlacementChance` in `src/core/order.ts`). A layout with P = 0 is refused as one that cannot be placed. A layout with P below 0.0028 is refused too: all 10,000 draws could fail. For example, 55 clips with repeats at positions 30 and 52 and `min_gap: 5` give P = 25/55 × 45/54 ≈ 0.379.

`scripts/order_ref.py` implements this too (`order_with_repeats`), and `tests/repeats.test.ts` checks the TypeScript against its vectors. A study without repeats orders exactly as before.

## Groups

A study may keep clips that belong together back to back, such as several takes of one shot (`parts.clips.grouped: true`, and a `group` on every clip in `study.yaml`). The order of the groups, and of the clips within each group, is still seeded per participant:

1. List the distinct group labels in the order they first appear among the clips in `study.yaml`.
2. Shuffle the labels from `key = "<seed>:groups:<participant>"`, as above.
3. For each label in that order, shuffle the group's clip codes (in `study.yaml` order) from `key = "<seed>:clips:<participant>:<group>"`, and append them.

`session_size` and `extend` then split this order into blocks as usual, so a block boundary can fall inside a group. A grouped study takes no repeats.

The browser needs the labels to derive the order, so `study.json` carries each clip's `group`. A label must therefore name nothing the reveal hides: `verify` scans `study.json` for banned terms, labels included, and checks that every drawn order keeps each group together. Grouping is design, not wording, so the instrument hash is unchanged.

`scripts/order_ref.py` implements this too (`order_with_groups`), and `tests/groups.test.ts` checks the TypeScript against its vectors. A study without `grouped` orders exactly as before.

## Stratified first block

A study may fix what the first block contains: one clip from each group (`parts.clips.first_block: { stratify_by: group }`, a `group` on every clip, and `session_size` equal to the number of distinct groups). The rest of the clips follow in a seeded order, as the extension.

1. List the distinct group labels in the order they first appear among the clips in `study.yaml`.
2. Shuffle the labels from `key = "<seed>:first:<participant>"`.
3. For each label in that order, shuffle that group's clip codes (in `study.yaml` order) from `key = "<seed>:clips:<participant>:<group>"` and take the first. These codes, in that order, are the first block.
4. Shuffle every other clip code (in `study.yaml` order) from `key = "<seed>:clips:<participant>"` and append them.

The first block is the first `session_size` codes, and the extension follows the block rule above. Within a group, every clip is equally likely to be the one that is drawn, whatever the group's size: a group of 12 clips and a group of 6 each contribute exactly one clip, so a clip of the larger group has half the chance of a clip of the smaller one. The first block is therefore balanced across groups, not across clips.

`first_block` is refused together with `repeats`, with `grouped`, and when `session_size` is not the number of distinct groups. As with Groups, the browser derives the order, so `study.json` carries each clip's `group`: a label must name nothing the reveal hides, and `verify` scans for it. `verify` also checks that every drawn first block covers each group exactly once.

`scripts/order_ref.py` implements this too (`order_with_first_block`), and `tests/first-block.test.ts` checks the TypeScript against its vectors and, over thousands of seeds, the coverage and the uniformity within each group. A study without `first_block` orders exactly as before.
