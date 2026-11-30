// Scale and layout for the scrubber's curve. Pure, so the baseline, the ticks and the seek maths are testable.

import { frameForTime } from "./clock.js";

export interface Sample {
  t: number;
  v: number | null;
  frame: number;
}
export interface Margin {
  l: number;
  r: number;
  t: number;
  b: number;
}
export interface Layout {
  width: number;
  height: number;
  margin: Margin;
  duration: number;
  lo: number;
  hi: number;
  ticks: number[];
  x: (t: number) => number;
  y: (v: number) => number;
}

/**
 * The chosen measure of each series point, in time order. A point's `t` is the authority: its
 * `frame` here is the frame the played clip shows at that time, whatever frame number the original had.
 */
export function samplesOf(series: readonly Record<string, unknown>[], measure: string, fps: number, frames: number): Sample[] {
  return series
    .map((p) => ({
      t: Number(p.t),
      v: typeof p[measure] === "number" && Number.isFinite(p[measure]) ? (p[measure] as number) : null,
      frame: frameForTime(Number(p.t), fps, frames),
    }))
    .filter((s) => Number.isFinite(s.t))
    .sort((a, b) => a.t - b.t);
}

function niceStep(raw: number) {
  const mag = 10 ** Math.floor(Math.log10(raw));
  const f = raw / mag;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * mag;
}

/** A value axis that starts at 0 (or below, if the measure does) and ends on a tick. */
export function niceDomain(values: number[], want = 4): { lo: number; hi: number; ticks: number[] } {
  const lo0 = Math.min(0, ...values);
  const hi0 = Math.max(...values, 1e-9);
  const step = niceStep((hi0 - lo0) / want);
  const lo = Math.floor(lo0 / step + 1e-9) * step;
  const hi = Math.ceil(hi0 / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(+v.toPrecision(10));
  return { lo, hi: ticks[ticks.length - 1], ticks };
}

export function layoutOf(samples: Sample[], duration: number, width: number, height: number, margin: Margin): Layout {
  const vs = samples.flatMap((s) => (s.v === null ? [] : [s.v]));
  const { lo, hi, ticks } = niceDomain(vs.length ? vs : [0]);
  const span = Math.max(duration, 1e-9);
  return {
    width, height, margin, duration: span, lo, hi, ticks,
    x: (t) => margin.l + (clamp01(t / span)) * (width - margin.l - margin.r),
    y: (v) => margin.t + (1 - (v - lo) / (hi - lo)) * (height - margin.t - margin.b),
  };
}

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

/** The time under a pointer at `px` (in the same space as the layout's width), clamped to the clip. */
export function timeAtX(px: number, L: Layout) {
  return clamp01((px - L.margin.l) / (L.width - L.margin.l - L.margin.r)) * L.duration;
}

/** SVG path data: a gap in the measure (a null) lifts the pen, it is never drawn as zero. */
export function pathOf(samples: Sample[], L: Layout): string {
  let d = "";
  let pen = false;
  for (const s of samples) {
    if (s.v === null) {
      pen = false;
      continue;
    }
    d += `${pen ? "L" : "M"}${L.x(s.t).toFixed(2)} ${L.y(s.v).toFixed(2)}`;
    pen = true;
  }
  return d;
}

/** Frame 0's level: the first sample that has a value, drawn as the baseline. */
export function baselineOf(samples: Sample[]): number | null {
  return samples.find((s) => s.v !== null)?.v ?? null;
}

/** The sample nearest in time to t that has a value. */
export function sampleAt(samples: Sample[], t: number): Sample | null {
  let best: Sample | null = null;
  for (const s of samples) if (s.v !== null && (best === null || Math.abs(s.t - t) < Math.abs(best.t - t))) best = s;
  return best;
}

/** The next (dir 1) or previous (-1) sample after the clip's current frame, or null at an end. */
export function stepSample(samples: Sample[], frame: number, dir: 1 | -1): Sample | null {
  if (dir === 1) return samples.find((s) => s.frame > frame) ?? null;
  for (let i = samples.length - 1; i >= 0; i--) if (samples[i].frame < frame) return samples[i];
  return null;
}
