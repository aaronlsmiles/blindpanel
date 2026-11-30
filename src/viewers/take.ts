// The format-1 take: one JSON file per generated clip, written by a bench and read by the viewers.
// Only the zod schema lives here; the page bundle uses check.ts, so a host's page never ships zod.
import { z } from "zod";

const text = z.string().nullish();
const num = z.number().nullish();

/** One sampled point of a per-frame measure. `t` (seconds, on the original clip) is the authority; `staged_frame` is the page copy's frame. */
export const SeriesPoint = z.looseObject({
  frame: z.number().int().nonnegative(),
  t: z.number().nonnegative(),
  staged_frame: z.number().int().nonnegative().nullish(),
  mid: num,
});

export const Take = z.looseObject({
  format: z.literal(1),
  take_id: z.string().min(1),
  clip_url: z.string().min(1),
  fps: z.number().positive().finite(),
  frames: z.number().int().positive(),

  engine: text,
  model: text,
  round: text,
  shot: text,
  look: text,
  route: text,
  parent_id: text,
  keep: text,
  length_s: num,
  holds: num,
  lasts: num,

  mid0: num,
  mid_mean: num,
  mid_max: num,
  mid_last: num,
  mid_rise: num,
  pixel_churn: num,
  motion_share: num,
  flow_median: num,
  colour_added: num,
  loop_check: z.union([z.number(), z.literal("still")]).nullish(),
  chamfer_mean_px: num,
  chamfer_max_px: num,
  drift_mean_px: num,
  drift_max_px: num,

  drawing_url: z.union([z.string(), z.array(z.string())]).nullish(),
  poster_url: text,
  width: z.number().int().positive().nullish(),
  height: z.number().int().positive().nullish(),
  credit: text,
  credit_note: text,
  original_url: text,
  caption: text,
  staged_frames: z.number().int().positive().nullish(),
  series: z.array(SeriesPoint).nullish(),
});

export type Take = z.infer<typeof Take>;
export type SeriesPoint = z.infer<typeof SeriesPoint>;

export const TakesIndex = z.looseObject({ ids: z.array(z.string()) });
export type TakesIndex = z.infer<typeof TakesIndex>;

export const takeJsonSchema = () => z.toJSONSchema(Take, { io: "input", unrepresentable: "any" });
