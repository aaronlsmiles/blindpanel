import { afterEach, describe, expect, test, vi } from "vitest";
import { readFileSync } from "node:fs";
import { Take, TakesIndex, takeJsonSchema } from "../src/viewers/take.js";
import { checkIndex, checkTake } from "../src/viewers/check.js";
import { clearCache, loadTake, loadTakesIndex } from "../src/viewers/cache.js";

const minimal = { format: 1, take_id: "t1", clip_url: "clips/t1.mp4", fps: 24, frames: 121 };
const full = {
  ...minimal,
  engine: "synthetic", model: "m", round: "r1", shot: "S1", look: "default", route: null, parent_id: null, keep: "Keep",
  length_s: 5.04, holds: 3, lasts: 2, mid0: 0.2, mid_mean: 0.2, mid_max: 0.3, mid_last: 0.2, mid_rise: 0, pixel_churn: 1.5,
  motion_share: 0.5, flow_median: 0.01, colour_added: 0, loop_check: "still", chamfer_mean_px: 1, chamfer_max_px: 2, drift_mean_px: 1, drift_max_px: 2,
  drawing_url: ["a.png", "b.png"], poster_url: "p.png", width: 160, height: 90, credit: "c", credit_note: "n", original_url: "o.mp4",
  caption: "words", staged_frames: 121, series: [{ frame: 0, t: 0, staged_frame: 0, mid: 0.2 }, { frame: 6, t: 0.25, staged_frame: 6, mid: null }],
};
const both = (x: unknown) => ({ zod: Take.safeParse(x).success, hand: (() => { try { checkTake(x); return true; } catch { return false; } })() });

describe("the format-1 take", () => {
  test("a minimal take is valid, and unknown keys pass through", () => {
    expect(Take.parse(minimal)).toEqual(minimal);
    const extra = { ...minimal, fx: 1.3, kind: "bench", nested: { a: 1 } };
    expect(Take.parse(extra)).toEqual(extra);
    expect(checkTake(extra)).toEqual(extra);
  });

  test("the five required fields", () => {
    for (const k of ["format", "take_id", "clip_url", "fps", "frames"]) {
      const { [k]: _gone, ...rest } = minimal as Record<string, unknown>;
      expect(both(rest), `without ${k}`).toEqual({ zod: false, hand: false });
    }
  });

  test("a full take is valid; null is allowed on every optional field", () => {
    expect(both(full)).toEqual({ zod: true, hand: true });
    const nulled = Object.fromEntries(Object.keys(full).map((k) => [k, (minimal as Record<string, unknown>)[k] ?? null]));
    expect(both(nulled)).toEqual({ zod: true, hand: true });
  });

  test("the zod schema and the page's reader agree on wrong types, field by field", () => {
    const wrong: Record<string, unknown> = {
      format: 2, take_id: "", clip_url: "", fps: 0, frames: 0, engine: 3, length_s: "5", mid0: "x", loop_check: "loop", drawing_url: [1],
      poster_url: 4, width: 0, height: 1.5, credit: {}, staged_frames: -1, series: {}, caption: [], keep: true, holds: NaN,
    };
    for (const [k, v] of Object.entries(wrong)) expect(both({ ...full, [k]: v }), `${k} = ${JSON.stringify(v)}`).toEqual({ zod: false, hand: false });
    for (const bad of [[{ frame: 0 }], [{ t: 0 }], [{ frame: 0, t: -1 }], [{ frame: 0, t: 0, mid: "a" }], [{ frame: 0.5, t: 0 }], [{ frame: 0, t: 0, staged_frame: "1" }], [3]])
      expect(both({ ...full, series: bad }), JSON.stringify(bad)).toEqual({ zod: false, hand: false });
    expect(both(null)).toEqual({ zod: false, hand: false });
    expect(both([minimal])).toEqual({ zod: false, hand: false });
  });

  test("an unsupported format says so", () => {
    expect(() => checkTake({ ...minimal, format: 2 })).toThrow(/unsupported take format 2/);
  });

  test("the index needs ids", () => {
    expect(TakesIndex.parse({ ids: ["a"], note: 1 })).toEqual({ ids: ["a"], note: 1 });
    expect(checkIndex({ ids: ["a"], note: 1 })).toEqual({ ids: ["a"], note: 1 });
    expect(() => checkIndex({ ids: [1] })).toThrow();
    expect(() => checkIndex({})).toThrow();
  });

  test("schema/take.schema.json is the generated schema", () => {
    const onDisk = JSON.parse(readFileSync(new URL("../schema/take.schema.json", import.meta.url), "utf8"));
    expect(onDisk).toEqual(JSON.parse(JSON.stringify(takeJsonSchema())));
    expect(onDisk.required).toEqual(["format", "take_id", "clip_url", "fps", "frames"]);
  });
});

describe("the shared fetch cache", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    clearCache();
  });
  const stub = (body: unknown, ok = true) => {
    const f = vi.fn(async () => ({ ok, status: ok ? 200 : 404, json: async () => body }));
    vi.stubGlobal("fetch", f);
    return f;
  };

  test("one request per URL, however many viewers ask", async () => {
    const f = stub(full);
    const url = "https://data.example/takes/t1.json";
    const [a, b] = await Promise.all([loadTake(url), loadTake(url)]);
    await loadTake(url);
    expect(f).toHaveBeenCalledTimes(1);
    expect(a).toEqual(b);
    await loadTake("https://data.example/takes/t2.json");
    expect(f).toHaveBeenCalledTimes(2);
  });

  test("relative media URLs resolve against the take file, and the cached JSON is not mutated", async () => {
    stub(full);
    const t = await loadTake("https://data.example/takes/t1.json");
    expect(t.clip_url).toBe("https://data.example/takes/clips/t1.mp4");
    expect(t.drawing_url).toEqual(["https://data.example/takes/a.png", "https://data.example/takes/b.png"]);
    expect(t.original_url).toBe("https://data.example/takes/o.mp4");
    expect(full.clip_url).toBe("clips/t1.mp4");
    const again = await loadTake("https://data.example/takes/t1.json");
    expect(again.clip_url).toBe(t.clip_url);
  });

  test("a failed request is not remembered", async () => {
    const f = stub({}, false);
    await expect(loadTake("https://data.example/t.json")).rejects.toThrow(/404/);
    await expect(loadTake("https://data.example/t.json")).rejects.toThrow(/404/);
    expect(f).toHaveBeenCalledTimes(2);
  });

  test("an invalid take rejects with the reason", async () => {
    stub({ ...minimal, fps: -1 });
    await expect(loadTake("https://data.example/bad.json")).rejects.toThrow(/fps/);
  });

  test("the index shares the cache", async () => {
    const f = stub({ ids: ["a", "b"] });
    expect((await loadTakesIndex("https://data.example/takes.json")).ids).toEqual(["a", "b"]);
    await loadTakesIndex("https://data.example/takes.json");
    expect(f).toHaveBeenCalledTimes(1);
  });
});
