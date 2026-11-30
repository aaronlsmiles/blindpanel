// A hand-written reader for the format-1 take. It mirrors the zod schema in take.ts (a test keeps the
// two in step) so that a page which only plays takes does not load a validation library.
import type { SeriesPoint, Take, TakesIndex } from "./take.js";

export class TakeError extends Error {}

const STRINGS = ["engine", "model", "round", "shot", "look", "route", "parent_id", "keep", "poster_url", "credit", "credit_note", "original_url", "caption"];
const NUMBERS = [
  "length_s", "holds", "lasts", "mid0", "mid_mean", "mid_max", "mid_last", "mid_rise", "pixel_churn", "motion_share",
  "flow_median", "colour_added", "chamfer_mean_px", "chamfer_max_px", "drift_mean_px", "drift_max_px",
];
const COUNTS = ["width", "height", "staged_frames"];

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const present = (x: unknown) => x !== undefined && x !== null;
const finite = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const count = (x: unknown, min: number): x is number => finite(x) && Number.isInteger(x) && x >= min;

export function checkTake(raw: unknown): Take {
  if (!isObj(raw)) throw new TakeError("a take is a JSON object");
  if (raw.format !== 1) throw new TakeError(`unsupported take format ${JSON.stringify(raw.format)} (this reader knows format 1)`);
  if (typeof raw.take_id !== "string" || !raw.take_id) throw new TakeError("take_id must be a non-empty string");
  if (typeof raw.clip_url !== "string" || !raw.clip_url) throw new TakeError("clip_url must be a non-empty string");
  if (!finite(raw.fps) || raw.fps <= 0) throw new TakeError("fps must be a positive number");
  if (!count(raw.frames, 1)) throw new TakeError("frames must be a whole number of at least 1");
  for (const k of STRINGS) if (present(raw[k]) && typeof raw[k] !== "string") throw new TakeError(`${k} must be a string or null`);
  for (const k of NUMBERS) if (present(raw[k]) && !finite(raw[k])) throw new TakeError(`${k} must be a number or null`);
  for (const k of COUNTS) if (present(raw[k]) && !count(raw[k], 1)) throw new TakeError(`${k} must be a positive whole number or null`);
  const lc = raw.loop_check;
  if (present(lc) && !finite(lc) && lc !== "still") throw new TakeError('loop_check must be a number, "still" or null');
  const d = raw.drawing_url;
  if (present(d) && typeof d !== "string" && !(Array.isArray(d) && d.every((u) => typeof u === "string")))
    throw new TakeError("drawing_url must be a URL, a list of URLs or null");
  if (present(raw.series)) {
    if (!Array.isArray(raw.series)) throw new TakeError("series must be a list or null");
    raw.series.forEach((p: unknown, i: number) => {
      if (!isObj(p) || !finite(p.t) || p.t < 0 || !count(p.frame, 0)) throw new TakeError(`series[${i}] needs t (seconds) and frame (a whole number)`);
      if (present(p.staged_frame) && !count(p.staged_frame, 0)) throw new TakeError(`series[${i}].staged_frame must be a whole number or null`);
      if (present(p.mid) && !finite(p.mid)) throw new TakeError(`series[${i}].mid must be a number or null`);
    });
  }
  return raw as Take;
}

export function checkIndex(raw: unknown): TakesIndex {
  if (!isObj(raw) || !Array.isArray(raw.ids) || !raw.ids.every((i) => typeof i === "string")) throw new TakeError("a takes index is an object with an `ids` list of strings");
  return raw as TakesIndex;
}

export type { SeriesPoint };
