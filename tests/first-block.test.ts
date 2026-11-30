import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import { parse, stringify } from "yaml";
import { loadStudy } from "../src/cli/load.js";
import { coversEachGroupOnce, verify } from "../src/cli/verify.js";
import vectors from "./fixtures/order-vectors.json" with { type: "json" };
import { orderKey, participantOrder, withFirstBlock } from "../src/core/order.js";
import { buildSubmission, validateSubmission } from "../src/core/payload.js";
import { shuffle } from "../src/core/rng.js";
import type { Study } from "../src/core/types.js";
import { issues, kitConfig, kitStudy, SESSIONS } from "./kit-helpers.js";

/** 66 clips in nine groups the size of a bench: two of 12 and seven of 6 */
const SIZES = [12, 12, 6, 6, 6, 6, 6, 6, 6];
const groupsOf = (sizes: number[]) => sizes.flatMap((n, g) => Array<string>(n).fill(`g${g + 1}`));
const firstBlock = (c: any) => {
  c.parts.clips.first_block = { stratify_by: "group" };
  c.parts.clips.session_size = new Set(c.items.clips.map((x: any) => x.group)).size;
};

describe("first block: order matches the Python reference", () => {
  test("there are vectors", () => {
    expect(vectors.first_block.length).toBeGreaterThanOrEqual(12);
  });
  test.each(vectors.first_block)("$seed / $participant", async ({ seed, participant, items, order }) => {
    expect(await withFirstBlock(items, seed, participant)).toEqual(order);
  });
  test("each vector is a permutation whose first block takes one clip per group", () => {
    for (const v of vectors.first_block) {
      expect([...v.order].sort()).toEqual(v.items.map((i) => i.code).sort());
      const g = new Map(v.items.map((i) => [i.code, i.group]));
      const labels = new Set(v.items.map((i) => i.group));
      expect(new Set(v.order.slice(0, labels.size).map((c) => g.get(c)))).toEqual(labels);
    }
  });
});

describe("first block: the scheme, step by step", () => {
  test("labels shuffled from :first:, one clip per group from the group's own key, the rest shuffled from the clips key", async () => {
    const items = [
      { code: "a1", group: "g2" }, { code: "b1", group: "g3" }, { code: "a2", group: "g2" },
      { code: "c1", group: "g4" }, { code: "b2", group: "g3" }, { code: "a3", group: "g2" },
    ];
    const p = "abcdefab-cdef-4abc-9def-abcdefabcdef";
    const first: string[] = [];
    for (const g of await shuffle(["g2", "g3", "g4"], orderKey("seed-1", "first", p)))
      first.push((await shuffle(items.filter((i) => i.group === g).map((i) => i.code), `seed-1:clips:${p}:${g}`))[0]);
    const rest = await shuffle(items.map((i) => i.code).filter((c) => !first.includes(c)), orderKey("seed-1", "clips", p));
    expect(await withFirstBlock(items, "seed-1", p)).toEqual([...first, ...rest]);
  });
  test("a clip without a group is refused", async () => {
    await expect(withFirstBlock([{ code: "a", group: "g" }, { code: "b" } as any], "s", "p")).rejects.toThrow("clip b has no group");
  });
});

describe("first block: schema", () => {
  const ok = (extra: (c: any) => void = () => {}) => kitConfig(groupsOf([3, 2, 2]), (c) => { firstBlock(c); c.parts.clips.extend = true; extra(c); });
  test("parses; a group without grouped is allowed here", () => {
    expect(issues(ok())).toEqual([]);
  });
  test.each([
    ["a clip without a group", (c: any) => delete c.items.clips[2].group, "items.clips.2.group", /first_block needs a group on every clip/],
    ["repeats", (c: any) => {
      c.parts.clips.extend = false;
      c.parts.clips.session_size = 8;
      c.parts.clips.repeats = { min_gap: 2, items: [{ of: "clip-0", position: 6 }] };
    }, "parts.clips.first_block", /first_block takes no repeats/],
    ["grouped", (c: any) => (c.parts.clips.grouped = true), "parts.clips.first_block", /first_block and grouped cannot be used together/],
    ["a session_size that is not the number of groups", (c: any) => (c.parts.clips.session_size = 4), "parts.clips.session_size", /session_size must be the number of groups \(3\)/],
    ["a stratify_by other than group", (c: any) => (c.parts.clips.first_block = { stratify_by: "label" }), "parts.clips.first_block.stratify_by", /./],
  ])("refuses first_block with %s, at its path", (_n, edit, path, message) => {
    expect(issues(ok(edit))).toContainEqual({ path, message: expect.stringMatching(message) });
  });
  test("a study without first_block still refuses a group nothing uses", () => {
    const got = issues(kitConfig(groupsOf([2, 2])));
    expect(got).toContainEqual({ path: "items.clips.0.group", message: expect.stringMatching(/parts\.clips\.grouped/) });
  });
});

describe("first block: compile and order", () => {
  test("study.json carries first_block and each clip's group; a study without it carries neither", async () => {
    const { study } = await kitStudy(groupsOf([3, 2, 2]), firstBlock);
    expect(study.parts.clips.first_block).toEqual({ stratify_by: "group" });
    expect(study.parts.clips.items.map((i) => i.group)).toEqual(["g1", "g1", "g1", "g2", "g2", "g3", "g3"]);
    const plain = await kitStudy(Array(4).fill(undefined));
    expect("first_block" in plain.study.parts.clips).toBe(false);
    expect(plain.study.parts.clips.items.every((i) => !("group" in i))).toBe(true);
  });
  test("a study without first_block orders exactly as the plain shuffle", async () => {
    const { study } = await kitStudy(Array(7).fill(undefined));
    for (const p of SESSIONS)
      expect((await participantOrder(study, p)).clips).toEqual(await shuffle(study.parts.clips.items.map((i) => i.code), orderKey(study.seed, "clips", p)));
  });
  test("over 1,000 seeds every first block covers each group exactly once", async () => {
    const { study } = await kitStudy(groupsOf(SIZES), firstBlock);
    const g = new Map(study.parts.clips.items.map((i) => [i.code, i.group]));
    for (let n = 0; n < 1000; n++) {
      const o = await participantOrder(study, `seed-${n}`);
      expect(o.blocks[0].clips).toHaveLength(9);
      expect(o.blocks[0].clips.map((c) => g.get(c)).sort()).toEqual(SIZES.map((_, i) => `g${i + 1}`).sort());
      expect([...o.clips].sort()).toEqual(study.parts.clips.items.map((i) => i.code).sort());
    }
  });
  test("within a group every clip is equally likely to be the one in the first block (within 0.02 of 1/12 over 4,000 seeds)", async () => {
    const { study } = await kitStudy(groupsOf(SIZES), firstBlock);
    const g = new Map(study.parts.clips.items.map((i) => [i.code, i.group]));
    const hits = new Map<string, number>();
    const N = 4000;
    for (let n = 0; n < N; n++)
      for (const c of (await participantOrder(study, `u-${n}`)).blocks[0].clips) hits.set(c, (hits.get(c) ?? 0) + 1);
    for (const it of study.parts.clips.items) {
      const size = study.parts.clips.items.filter((x) => x.group === g.get(it.code)).length;
      // 0.02 is about 4.6 standard deviations of a share for a group of 12 at this N, and 3.4 for a group of 6
      expect(Math.abs((hits.get(it.code) ?? 0) / N - 1 / size), it.code).toBeLessThan(0.02);
    }
  });
  test("blocks: the first block is session_size codes, then the extension follows", async () => {
    const { study } = await kitStudy(groupsOf([3, 2, 2]), (c) => { firstBlock(c); c.parts.clips.extend_size = 2; });
    const o = await participantOrder(study, SESSIONS[0]);
    expect(o.blocks.map((b) => b.clips.length)).toEqual([3, 2, 2]);
  });
});

describe("first block: the server derives and checks the order", () => {
  test("the derived order validates; the plain shuffle of the same clips is refused", async () => {
    const { study } = await kitStudy(groupsOf([3, 2, 2]), firstBlock);
    const s: Study = study;
    const o = await participantOrder(s, SESSIONS[1]);
    const answers = { baseline: {}, clips: Object.fromEntries(o.blocks[0].clips.map((x) => [x, { drawn: 4, same: 2 }])) };
    const sub = buildSubmission(s, { session: SESSIONS[1], order: o, blocks: 1, answers, delivery: { autoplay: true, keyboard: false, seconds: 40 } });
    expect(await validateSubmission(s, JSON.parse(JSON.stringify(sub)))).toMatchObject({ ok: true });
    const flat = await shuffle(s.parts.clips.items.map((i) => i.code), orderKey(s.seed, "clips", SESSIONS[1]));
    expect(flat.slice(0, 3)).not.toEqual(o.blocks[0].clips);
    const bad = { ...sub, order: { ...sub.order, clips: flat.slice(0, 3) } };
    expect(await validateSubmission(s, bad)).toMatchObject({ ok: false, error: "order.clips does not match the order derived from the session" });
  });
});

describe("first block: verify", () => {
  const EX = join(import.meta.dirname, "../examples/synthetic");
  const FIRST = "every first block covers each group once";
  const dir = mkdtempSync(join(tmpdir(), "bp-first-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  async function copy(first: boolean) {
    const d = mkdtempSync(join(dir, "s-"));
    cpSync(EX, d, { recursive: true });
    const y = join(d, "study.yaml");
    const c = parse(readFileSync(y, "utf8"));
    const groups: Record<string, string> = { "box-still_engine-alpha": "box", "box-drift_engine-beta": "box", "grid-blur_engine-gamma": "grid" };
    for (const x of c.items.clips) x.group = groups[x.id];
    if (first) Object.assign(c.parts.clips, { first_block: { stratify_by: "group" }, session_size: 2 });
    else c.parts.clips.grouped = true;
    writeFileSync(y, stringify(c));
    return loadStudy(y);
  }
  test("passes, naming the check, for a first_block study", async () => {
    const cs = await verify(await copy(true));
    expect(cs.find((c) => c.name === FIRST)).toEqual({ name: FIRST, ok: true });
  });
  test("a study without first_block has no such check", async () => {
    expect((await verify(await copy(false))).map((c) => c.name)).not.toContain(FIRST);
  });
  test("coversEachGroupOnce fails a block that repeats a group", () => {
    const g = new Map<string, string | undefined>([["a", "x"], ["b", "x"], ["c", "y"]]);
    expect(coversEachGroupOnce(["a", "c"], g)).toBe(true);
    expect(coversEachGroupOnce(["a", "b"], g)).toBe(false);
    expect(coversEachGroupOnce(["a"], g)).toBe(false);
  });
});
