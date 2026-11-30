import { describe, expect, test } from "vitest";
import { clamp, durationOf, frameAt, frameForTime, frameOfMediaTime, frameStart, holdTime, timeFor, wrap } from "../src/viewers/clock.js";
import { baselineOf, layoutOf, niceDomain, pathOf, sampleAt, samplesOf, stepSample, timeAtX } from "../src/viewers/curve.js";

describe("the clock", () => {
  test("maps times to frames and back to mid-frame times", () => {
    expect(frameAt(0, 24)).toBe(0);
    expect(frameAt(1.0, 24)).toBe(24);
    expect(frameAt(timeFor(96, 24), 24)).toBe(96);
    expect(timeFor(0, 24)).toBeCloseTo(1 / 48, 12);
    expect(frameOfMediaTime(96 / 24, 24)).toBe(96);
    expect(frameOfMediaTime(96 / 24 - 1e-9, 24)).toBe(96);
    expect(frameAt(frameStart(36, 24), 24)).toBe(36);
  });

  test("wraps frame steps around the loop", () => {
    expect(wrap(-1, 121)).toBe(120);
    expect(wrap(121, 121)).toBe(0);
    expect(wrap(5, 121)).toBe(5);
    expect(wrap(1, 1)).toBe(0);
  });

  test("each clip turns the one shared time into its own frame", () => {
    const t = 2.5;
    expect(frameForTime(t, 24, 121)).toBe(60);
    expect(frameForTime(t, 12, 30)).toBe(29); // a 30-frame, 12 fps clip is only 2.5 s long: it holds its last frame
    expect(frameForTime(t, 24, 96)).toBe(60);
    expect(frameForTime(10, 24, 96)).toBe(95);
    expect(frameForTime(-1, 24, 96)).toBe(0);
  });

  test("a shorter clip is held on its last frame, in the middle of it", () => {
    expect(holdTime(10, 24, 96)).toBeCloseTo(95.5 / 24, 12);
    expect(frameAt(holdTime(10, 24, 96), 24)).toBe(95);
    expect(holdTime(1, 24, 96)).toBe(1);
    expect(holdTime(-1, 24, 96)).toBe(0);
  });

  test("durations differ per clip", () => {
    expect([121, 96, 30].map((n, i) => durationOf(n, [24, 24, 12][i]))).toEqual([121 / 24, 4, 2.5]);
    expect(clamp(5, 0, 3)).toBe(3);
  });
});

describe("the curve", () => {
  const series = [0, 6, 12, 18, 24].map((f, i) => ({ frame: f, t: f / 24, mid: [0.2, 0.3, null, 0.1, 0.25][i] }));
  const M = { l: 40, r: 10, t: 10, b: 20 };

  test("a sample's frame comes from its time, so a re-timed copy still lines up", () => {
    // frame 9 of a 30 fps original is at 0.3 s: frame 7 of the 24 fps page copy
    expect(samplesOf([{ frame: 9, t: 0.3, mid: 1 }], "mid", 24, 121)[0].frame).toBe(7);
    expect(samplesOf([{ frame: 9, t: 99, mid: 1 }], "mid", 24, 121)[0].frame).toBe(120);
  });

  test("takes the chosen measure, with nulls kept as gaps", () => {
    const s = samplesOf(series, "mid", 24, 121);
    expect(s.map((x) => x.v)).toEqual([0.2, 0.3, null, 0.1, 0.25]);
    expect(samplesOf([{ t: 0.5, mid: 1 }], "mid", 24, 121)[0].frame).toBe(12);
    expect(samplesOf(series, "other", 24, 121).every((x) => x.v === null)).toBe(true);
  });

  test("the value axis starts at zero and ends on a tick", () => {
    expect(niceDomain([0.2, 0.31])).toMatchObject({ lo: 0, hi: 0.4 });
    expect(niceDomain([0, 0])).toMatchObject({ lo: 0 });
    expect(niceDomain([-0.3, 0.5]).lo).toBeLessThan(0);
    const d = niceDomain([0.2, 0.31]);
    expect(d.ticks[0]).toBe(d.lo);
    expect(d.ticks.at(-1)).toBe(d.hi);
  });

  test("time maps to x across the plot area, and back", () => {
    const L = layoutOf(samplesOf(series, "mid", 24, 121), 5, 400, 120, M);
    expect(L.x(0)).toBe(40);
    expect(L.x(5)).toBe(390);
    expect(L.x(99)).toBe(390);
    expect(L.y(L.lo)).toBe(100);
    expect(L.y(L.hi)).toBe(10);
    expect(timeAtX(40, L)).toBe(0);
    expect(timeAtX(390, L)).toBe(5);
    expect(timeAtX(215, L)).toBeCloseTo(2.5, 12);
    expect(timeAtX(-50, L)).toBe(0);
    expect(timeAtX(900, L)).toBe(5);
  });

  test("the baseline is frame 0's level", () => {
    expect(baselineOf(samplesOf(series, "mid", 24, 121))).toBe(0.2);
    expect(baselineOf(samplesOf([{ t: 0, mid: null }, { t: 1, mid: 0.4 }], "mid", 24, 121))).toBe(0.4);
    expect(baselineOf([])).toBeNull();
  });

  test("the path lifts the pen over a gap", () => {
    const s = samplesOf(series, "mid", 24, 121);
    const d = pathOf(s, layoutOf(s, 1, 400, 120, M));
    expect(d.match(/M/g)).toHaveLength(2);
    expect(d.match(/L/g)).toHaveLength(2);
  });

  test("the nearest sample, and stepping from one sample to the next", () => {
    const s = samplesOf(series, "mid", 24, 121);
    expect(sampleAt(s, 0.26)?.frame).toBe(6);
    expect(sampleAt(s, 0.5)?.frame).toBe(6); // frame 12 has no value, so the nearest valued sample answers
    expect(stepSample(s, 6, 1)?.frame).toBe(12);
    expect(stepSample(s, 7, 1)?.frame).toBe(12);
    expect(stepSample(s, 7, -1)?.frame).toBe(6);
    expect(stepSample(s, 0, -1)).toBeNull();
    expect(stepSample(s, 24, 1)).toBeNull();
  });
});
