import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";
import vectors from "./fixtures/order-vectors.json" with { type: "json" };
import { compile } from "../src/core/compile.js";
import { StudyConfig } from "../src/core/schema.js";
import { orderKey, participantOrder, withGroups } from "../src/core/order.js";
import { shuffle } from "../src/core/rng.js";
import { buildSubmission, validateSubmission } from "../src/core/payload.js";
import type { Study } from "../src/core/types.js";

const DIR = join(import.meta.dirname, "fixtures/mini");
const read = (p: string) => readFileSync(join(DIR, p), "utf8");
const io = { readText: read, listDir: (p: string) => (p === "reference/" ? ["ratings-R1.json", "ratings-R2.json"] : []) };
const SESSIONS = [
  "11111111-1111-4111-8111-111111111111",
  "22222222-2222-4222-8222-222222222222",
  "33333333-3333-4333-8333-333333333333",
  "44444444-4444-4444-8444-444444444444",
];

/** The mini study (three clips) grouped: clip-a and clip-c in group g1, clip-b in g2. */
function grouped(edit: (c: any) => void = () => {}) {
  const c = parse(read("study.yaml"));
  c.parts.clips.grouped = true;
  const groups: Record<string, string> = { "clip-a_engine-alpha": "g1", "clip-b_engine-beta": "g2", "clip-c_engine-alpha": "g1" };
  for (const x of c.items.clips) x.group = groups[x.id];
  edit(c);
  return c;
}

/** n clips in the given groups (clip-0 … clip-<n−1>), one block. */
function many(groups: string[]) {
  const c = parse(read("study.yaml"));
  c.parts.clips.grouped = true;
  c.parts.clips.extend = false;
  c.parts.clips.session_size = groups.length;
  c.items.clips = groups.map((g, i) => ({ id: `clip-${i}`, reference: "panel-a", file: `clip-${i}.mp4`, label: "X", group: g }));
  return c;
}

const issues = (c: unknown) => {
  const r = StudyConfig.safeParse(c);
  return r.success ? [] : r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
};

/** the group of each code, from a compiled study */
const groupOf = (s: Study) => new Map(s.parts.clips.items.map((i) => [i.code, i.group]));

/** true when each group's codes sit in one unbroken run */
function together(order: string[], group: Map<string, string | undefined>) {
  const runs = order.map((c) => group.get(c)).filter((g, i, a) => i === 0 || g !== a[i - 1]);
  return new Set(runs).size === runs.length;
}

describe("groups: order matches the Python reference", () => {
  test("there are group vectors", () => {
    expect(vectors.groups.length).toBeGreaterThanOrEqual(6);
  });
  test.each(vectors.groups)("$seed / $participant", async ({ seed, participant, items, order }) => {
    expect(await withGroups(items, seed, participant)).toEqual(order);
  });
  test("each vector keeps its groups together, in a shuffled group order", () => {
    for (const v of vectors.groups) {
      const g = new Map(v.items.map((i) => [i.code, i.group]));
      expect(together(v.order, g)).toBe(true);
      expect([...v.order].sort()).toEqual(v.items.map((i) => i.code).sort());
    }
  });
});

describe("groups: the scheme, step by step", () => {
  test("groups in the order of the shuffled labels; each group's clips in its own seeded order", async () => {
    const items = [
      { code: "a1", group: "g2" }, { code: "b1", group: "g3" }, { code: "a2", group: "g2" },
      { code: "c1", group: "g4" }, { code: "b2", group: "g3" }, { code: "a3", group: "g2" },
    ];
    const p = "abcdefab-cdef-4abc-9def-abcdefabcdef";
    // labels in first-appearance order, shuffled from "<seed>:groups:<participant>"
    const labels = await shuffle(["g2", "g3", "g4"], orderKey("seed-1", "groups", p));
    const want: string[] = [];
    for (const g of labels)
      want.push(...(await shuffle(items.filter((i) => i.group === g).map((i) => i.code), `seed-1:clips:${p}:${g}`)));
    expect(await withGroups(items, "seed-1", p)).toEqual(want);
  });
  test("a clip without a group is refused", async () => {
    await expect(withGroups([{ code: "a", group: "g" }, { code: "b" } as any], "s", "p")).rejects.toThrow("clip b has no group");
  });
});

describe("groups: schema", () => {
  test("a grouped study parses", () => {
    expect(issues(grouped())).toEqual([]);
  });
  test.each([
    ["a clip without a group", (c: any) => delete c.items.clips[1].group, "items.clips.1.group", /grouped study needs a group on every clip/],
    ["a group on a study that is not grouped", (c: any) => delete c.parts.clips.grouped, "items.clips.0.group", /parts\.clips\.grouped/],
    ["grouped: false with groups", (c: any) => (c.parts.clips.grouped = false), "items.clips.0.group", /parts\.clips\.grouped/],
    ["repeats in a grouped study", (c: any) => {
      c.parts.clips.extend = false;
      c.parts.clips.session_size = 4;
      c.parts.clips.repeats = { min_gap: 2, items: [{ of: "clip-b_engine-beta", position: 4 }] };
    }, "parts.clips.repeats", /a grouped study takes no repeats/],
    ["a group label with a space", (c: any) => (c.items.clips[0].group = "shot two"), "items.clips.0.group", /letters, digits/],
  ])("refuses %s, at its path", (_name, edit, path, message) => {
    const got = issues(grouped(edit));
    expect(got).toContainEqual({ path, message: expect.stringMatching(message) });
  });
  test("a study without groups is unaffected", () => {
    expect(issues(parse(read("study.yaml")))).toEqual([]);
  });
});

describe("groups: compile", () => {
  test("each clip item carries its group and the part says grouped; the wording hash is unchanged", async () => {
    const plain = await compile(StudyConfig.parse(parse(read("study.yaml"))), io);
    const c = await compile(StudyConfig.parse(grouped()), io);
    expect(c.study.parts.clips.grouped).toBe(true);
    expect(c.study.parts.clips.items.map((i) => i.group)).toEqual(["g1", "g2", "g1"]);
    expect(c.lock.text_sha256).toBe(plain.lock.text_sha256);
    expect(c.media).toEqual(plain.media);
    expect(c.study.parts.clips.items.map((i) => i.code)).toEqual(plain.study.parts.clips.items.map((i) => i.code));
  });
  test("a study without groups compiles exactly as before: no grouped key, no group on any item", async () => {
    const plain = await compile(StudyConfig.parse(parse(read("study.yaml"))), io);
    expect("grouped" in plain.study.parts.clips).toBe(false);
    expect(plain.study.parts.clips.items.every((i) => !("group" in i))).toBe(true);
  });
});

describe("groups: participantOrder", () => {
  test("a grouped study's clips are withGroups of its items, every group kept together", async () => {
    const c = await compile(StudyConfig.parse(many(["g2", "g3", "g2", "g4", "g3", "g2", "g4", "g5"])), io);
    const s = c.study;
    const firsts = new Set<string>();
    for (const p of SESSIONS) {
      const o = await participantOrder(s, p);
      const items = s.parts.clips.items.map((i) => ({ code: i.code, group: i.group! }));
      expect(o.clips).toEqual(await withGroups(items, s.seed, p));
      expect(together(o.clips, groupOf(s))).toBe(true);
      expect(o.blocks).toHaveLength(1);
      firsts.add(o.clips.join());
    }
    expect(firsts.size).toBeGreaterThan(1);
  });
  test("without groups the order is the plain shuffle, unchanged", async () => {
    const c = await compile(StudyConfig.parse(parse(read("study.yaml"))), io);
    for (const p of SESSIONS) {
      const o = await participantOrder(c.study, p);
      expect(o.clips).toEqual(await shuffle(c.study.parts.clips.items.map((i) => i.code), orderKey(c.study.seed, "clips", p)));
    }
  });
  test("blocks split the grouped order at session_size, and each block's stills come first", async () => {
    const c = await compile(StudyConfig.parse(grouped((x: any) => (x.parts.clips.session_size = 2))), io);
    const o = await participantOrder(c.study, SESSIONS[0]);
    expect(o.blocks.map((b) => b.clips)).toEqual([o.clips.slice(0, 2), o.clips.slice(2)]);
    expect(together(o.clips, groupOf(c.study))).toBe(true);
  });
});

describe("groups: payload", () => {
  test("the derived grouped order validates; the same clips in another order are refused", async () => {
    const c = await compile(StudyConfig.parse(many(["g2", "g3", "g2", "g4", "g3", "g2"])), io);
    const s = c.study;
    const order = await participantOrder(s, SESSIONS[1]);
    const answers = {
      baseline: Object.fromEntries(order.blocks[0].baseline.map((p) => [p, { still: 3 }])),
      clips: Object.fromEntries(order.clips.map((x) => [x, { drawn: 4, same: 2 }])),
    };
    const sub = buildSubmission(s, { session: SESSIONS[1], order, blocks: 1, answers, delivery: { autoplay: true, keyboard: false, seconds: 40 } });
    expect(await validateSubmission(s, JSON.parse(JSON.stringify(sub)))).toMatchObject({ ok: true });
    const flat = await shuffle(s.parts.clips.items.map((i) => i.code), orderKey(s.seed, "clips", SESSIONS[1]));
    expect(flat).not.toEqual(order.clips);
    const bad = { ...sub, order: { ...sub.order, clips: flat } };
    expect(await validateSubmission(s, bad)).toMatchObject({ ok: false, error: "order.clips does not match the order derived from the session" });
  });
});
