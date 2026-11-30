// Writes ../takes/*.json for the synthetic clips. The `mid` series is the mean luma (0 to 1) of the
// area under the frame-number strip at every sixth frame: a plain per-frame measure standing in for
// the mid-grey share a real bench would compute. Nothing here comes from a model or a third party.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";

const clips = [
  { id: "a", fps: 24, frames: 121, shot: "S1", caption: "A dark bar crosses a ground that lightens: the synthetic clip behind most of this page." },
  { id: "b", fps: 24, frames: 96, shot: "S2", caption: "The same drawing for 96 frames, so two clips can differ in length." },
  { id: "c", fps: 12, frames: 30, shot: "S3", caption: "Thirty frames at 12 fps: the same 2.5 s as 60 frames of the first clip." },
  { id: "long", fps: 24, frames: 720, shot: "S4", caption: "Thirty seconds." },
  { id: "one", fps: 24, frames: 1, shot: "S5", series: false, caption: "One frame, and no per-frame measure.", note: `${"A credit note that runs on well past a line, to see where it wraps. ".repeat(6)}Averyveryveryverylongwordwithnospacesinitatallthatmustnotpushthepageoutsideitscolumn.` },
];

const mean = (file) => {
  const out = execFileSync("ffmpeg", ["-v", "error", "-i", file, "-vf", "crop=160:74:0:16,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-", "-f", "null", "-"], { encoding: "utf8" });
  return [...out.matchAll(/YAVG=([\d.]+)/g)].map((m) => Number(m[1]) / 255);
};
const r4 = (x) => Math.round(x * 1e4) / 1e4;

mkdirSync("../takes", { recursive: true });
for (const c of clips) {
  const per = mean(`clip-${c.id}.mp4`);
  if (per.length !== c.frames) throw new Error(`clip-${c.id}: ${per.length} frames measured, ${c.frames} expected`);
  const series = c.series === false ? null : per.flatMap((v, f) => (f % 6 === 0 ? [{ frame: f, t: r4(f / c.fps), staged_frame: f, mid: r4(v) }] : []));
  const take = {
    format: 1,
    take_id: `syn-${c.id}`,
    engine: "synthetic",
    model: "ffmpeg",
    round: "r0",
    shot: c.shot,
    look: "default",
    route: null,
    length_s: r4(c.frames / c.fps),
    fps: c.fps,
    frames: c.frames,
    parent_id: null,
    keep: null,
    mid0: r4(per[0]),
    mid_last: r4(per.at(-1)),
    clip_url: `../media/clip-${c.id}.mp4`,
    drawing_url: ["../media/panel-start.png", "../media/panel-end.png"],
    poster_url: `../media/poster-${c.id}.png`,
    width: 160,
    height: 90,
    credit: "Synthetic clip, CC0",
    credit_note: c.note ?? "Made with ffmpeg; no model involved.",
    original_url: `../media/clip-${c.id}.mp4`,
    caption: c.caption,
    staged_frames: c.frames,
    series,
  };
  writeFileSync(`../takes/take-${c.id}.json`, JSON.stringify(take, null, 2) + "\n");
}
writeFileSync("../takes/takes.json", JSON.stringify({ ids: clips.map((c) => `take-${c.id}`) }, null, 2) + "\n");
console.log("wrote takes/");
