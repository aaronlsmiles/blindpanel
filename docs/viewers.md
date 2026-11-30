# Viewers

Two framework-free elements for looking at generated clips, under `blindpanel/viewers`: `<bp-clip-compare>` (a clip beside its source panels, or two clips on one clock) and `<bp-scrubber>` (a curve of a per-frame measure under the clip, which seeks it). They are plain custom elements in the light DOM, styled in the same `@layer blindpanel` and themed through the same `--bp-*` tokens as the rating page. A working page is [examples/viewers/index.html](../examples/viewers/index.html) (synthetic CC0 clips).

```bash
npm run build && node scripts/serve.mjs . 5314     # then open http://127.0.0.1:5314/examples/viewers/index.html
```

## Mounting one from a take file (any page, no framework)

A take id and the URL of its data are one URL. That is the whole recipe:

```html
<link rel="stylesheet" href="/blindpanel/viewers/style.css">
<bp-clip-compare src="https://data.example/takes/syn-a.json"></bp-clip-compare>
<script type="module">
  import { defineViewers } from "/blindpanel/viewers/index.js";
  defineViewers();
</script>
```

In an Astro page (or any bundler), with the package installed:

```astro
<bp-clip-compare src={`${DATA}/takes/${id}.json`}></bp-clip-compare>
<script>
  import { defineViewers } from "blindpanel/viewers";
  import "blindpanel/viewers/style.css";
  defineViewers();
</script>
```

With a `src` and no children the element renders everything itself from the take: the source panel(s) (`drawing_url`), the clip, the controls, the credit line and the caption. `defineViewers()` is idempotent and does nothing in Node, so it is safe in server code.

The page bundle imports no package: the take is checked by a small reader, not by zod. The zod schema is the separate entry `blindpanel/viewers/schema` (for a bench or a test that validates its own output).

## `<bp-clip-compare>`

| Attribute | Meaning |
|---|---|
| `src` | URL of a take JSON (format 1). The primary clip. |
| `src-b` | A second take, shown beside the first on the same clock. |
| `fps`, `frames`, `fps-b`, `frames-b` | Only for markup written without a take: the clip's rate and frame count (the count is read from the video when omitted; the rate defaults to 24). |
| `aspect` | A ratio such as `16 / 9`, reserved before the clip loads when no take or `width`/`height` gives one. |
| `label`, `label-b` | Names for the clips' captions (default "Clip", or "Clip A" and "Clip B" for two). The panels are labelled "Source", or "Start" and "End". Only for the generated layout; in your own markup you write the labels. |
| `autoplay` | Start (muted) once the element is on screen. Off by default, and never under `prefers-reduced-motion`. |

Controls, in one compact row: Play / Pause, ‹ › to step one frame (the primary clip's frames, looping at the ends), "↺ Start" (its accessible name is "Play from the start", or "Play both from the start" with two clips) and a speed group, 0.25, 0.5, 1×. Buttons are 44 px tall on touch and about 34 px with a mouse. The readout, on the right (under the buttons when the element is narrower than 420 px), is `frame n / N · t s` with n counted from 0 and N the frame count, so frame 36 of a 24 fps clip is 1.50 s. With two clips it adds the second clip's frame (`· B 29 / 30`).

**Layout.** The element is a container, so the layout follows its own width. Wide: the source panels on the left, the clip(s) on the right with the toolbar directly under them. Narrower than 600 px: the clip(s), the toolbar, then the panels in a row, so a phone shows a clip and its controls together. Each figure has a small label. In your own markup the toolbar is inserted directly after the last `<video>`.

**One clock, in time.** The clock is in seconds; each clip turns the shared time into its own frame from its own `fps` and `frames`, so clips of 120, 121 and 124 frames, or at 24 and 12 fps, stay together. The longer clip keeps the time and the other is slaved to it; a shorter clip holds its last frame. Seeks go to the middle of the frame, which is what makes a frame-accurate landing in browsers that round either way. Stepping and the scrubber work in the primary clip's frames.

**Credits.** When a take has `credit`, `credit_note` or `original_url`, the element shows them above the caption (the link text is "original file"; only http(s) links are made clickable). Re-encoded clips should carry them.

**Captions.** An author's caption child (a `<figcaption>` or any element with `data-bp-caption`) is kept, with the credits just above it. With none, the take's `caption` is shown if it has one. Take text is always inserted as text, never parsed as markup.

**Methods and properties** (for a host page that wants to drive it): `play()`, `pause()`, `toggle()`, `step(±n)`, `seekFrame(n)`, `seekTime(seconds)`, `playFromStart()`, `setRate(r)`, `frame` (the primary clip's current frame) and `info` (`{ fps, frames, duration, take }`).

### Without JavaScript: server-rendered children

Write the plain elements inside it. The script upgrades them: it removes the native controls (and `loop` and `autoplay`, which would fight the clock), adds the shared ones, and leaves your markup in place. Without the script (or before it arrives) the page is a normal `<video controls>`, image and caption.

```html
<bp-clip-compare src="/takes/syn-a.json">
  <figure>
    <video controls muted preload="none" width="1280" height="720" poster="/p/syn-a.jpg" src="/clips/syn-a.mp4" aria-label="Clip"></video>
    <img src="/drawings/S9.png" alt="The source drawing" width="1280" height="720">
    <figcaption>Your words, kept as written.</figcaption>
  </figure>
</bp-clip-compare>
```

The `src` still supplies the frame rate, count, series and credits; without a `src`, give `fps` and `frames` as attributes. If the take cannot be loaded, the element says so and leaves your markup alone.

## `<bp-scrubber for="id">`

A curve of a measure over time, with frame 0's level as a dashed baseline, a gold playhead and an optional marker.

| Attribute | Meaning |
|---|---|
| `for` | The `id` of the `<bp-clip-compare>` it follows and drives. |
| `measure` | The series key to draw (default `mid`, the mid-grey share). |
| `measure-label` | How the measure is named in the readout (default `mid-grey`). |
| `break-frame`, `break-label` | A marker drawn on the curve at that frame, with its label. |

The `series` property takes any other series: an array of points `{ t: seconds, <measure>: number }`.

It is `role="slider"`, over the clip's frames (`aria-valuemin` 0, `aria-valuemax` frames − 1, `aria-valuenow` the frame, `aria-valuetext` like "frame 36 of 121, 1.50 s, mid-grey 0.24"). Click or drag seeks. Keys: Right/Up and Left/Down move one sample, Shift moves one frame, Home and End go to the ends. A `<details>` table under it lists the same values. A take with no series (or no values in it) gets a plain "no per-frame measure" message in the same space, not a blank box. Children written inside `<bp-scrubber>` are only a no-JavaScript fallback: the script replaces them.

A sample's `t` places it on the clip, not its `frame`: the measures may have been taken on the original, while the page plays a re-timed copy (`staged_frame`).

## Events

Coupling between the two elements is by events alone, so a host can listen or drive either one.

| Event | From | Detail |
|---|---|---|
| `bp-take` | the clip, when its take(s) have loaded or its frame count becomes known | `{ fps, frames, duration, take }` |
| `bp-timeupdate` | the clip, on every presented frame and every seek | `{ t, frame }`: `t` is the primary clip's frame start in seconds |
| `bp-seek` | sent to the clip (by the scrubber, or a host) | `{ t }` seconds; the clip seeks to the frame it shows at `t` |

`bp-take` and `bp-timeupdate` bubble. `bp-seek` is dispatched on the clip itself. A scrubber matches events by the clip's `id`, so it works whichever element is defined first.

## The take format (format 1)

One JSON file per take, written by a bench and read by the viewers. Relative media URLs are resolved against the take file's own URL. [schema/take.schema.json](../schema/take.schema.json) is generated from the zod schema (`blindpanel/viewers/schema`; `npm run schema`).

- **Required:** `format` (1), `take_id`, `clip_url`, `fps`, `frames`.
- **Optional, and null is allowed:** `engine`, `model`, `round`, `shot`, `look`, `route`, `parent_id`, `keep`, `length_s`, `holds`, `lasts`; the measures `mid0`, `mid_mean`, `mid_max`, `mid_last`, `mid_rise`, `pixel_churn`, `motion_share`, `flow_median`, `colour_added`, `loop_check` (a number or `"still"`), `chamfer_mean_px`, `chamfer_max_px`, `drift_mean_px`, `drift_max_px`; `drawing_url` (one URL or a list: the source panels, start above end), `poster_url`, `width`, `height` (to reserve the space), `credit`, `credit_note`, `original_url`, `caption`, `staged_frames`; and `series`.
- **`series`:** a list of `{ frame, t, staged_frame, mid }`, sampled every sixth frame of the original. `t` (seconds) is the authority; `frame` is the original's frame and `staged_frame` the page copy's; `mid` may be null.
- **Unknown keys pass through**, so a bench can write more than the viewers read.

`loadTake(url)` and `loadTakesIndex(url)` (an optional `takes.json` of `{ "ids": [...] }`) are exported for a host that wants the data itself. They share one fetch cache: a URL is requested once per page, however many viewers use it.

## Theming

The viewers read `--bp-paper`, `--bp-ground`, `--bp-raised`, `--bp-ink`, `--bp-muted`, `--bp-faint`, `--bp-line`, `--bp-control`, `--bp-accent-line` (the playhead, markers and focus ring), `--bp-radius` and `--bp-gap`, set on any ancestor; without them they fall back to the default light and dark theme (`prefers-color-scheme`, or `data-theme` on `<html>`). The font is the host's. Everything is in `@layer blindpanel`, so a host's unlayered rule wins without `!important`. Nothing in them animates by transition.

## Browsers and the phone budget

- **Frame callbacks.** The frame counter follows `requestVideoFrameCallback` where it exists (Chromium, Safari) and `requestAnimationFrame` where it does not (Firefox), where it can lag the picture by up to one display frame. Frame-accurate seeks are tested in Chromium and WebKit with a clip that carries its own frame number; Firefox is not in the end-to-end run.
- **Nothing loads until asked.** Videos get `preload="none"` (unless you set one), a `poster` from `poster_url`, and reserved space from `width`/`height` (a take's, or yours), `aspect`, or 16 / 9, so nothing moves when a clip loads. A seek or Play starts the download. Panels are `loading="lazy"`.
- **Off screen, paused.** A playing clip is paused when it scrolls out of view. Nothing autoplays unless the element has `autoplay`, and not under reduced motion.
- **Many viewers.** Each element owns its clock; only the fetch cache is shared.
