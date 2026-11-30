import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import { loadStudy } from "../src/cli/load.js";
import { main } from "../src/cli/main.js";
import { buildSite } from "../src/cli/site.js";
import { verify } from "../src/cli/verify.js";
import { participantOrder } from "../src/core/order.js";

const Y = join(import.meta.dirname, "../examples/rating-kit/study.yaml");
const tmp = mkdtempSync(join(tmpdir(), "bp-kit-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe("examples/rating-kit uses every 0.5 key", () => {
  test("it validates, compiles, builds and passes verify", async () => {
    expect(await main(["validate", Y])).toBe(0);
    const l = await loadStudy(Y);
    const out = buildSite(l, join(tmp, "site"));
    const cs = await verify(l, { dist: out });
    expect(cs.filter((c) => !c.ok)).toEqual([]);
    expect(cs.map((c) => c.name)).toContain("every first block covers each group once");
    const served = JSON.parse(readFileSync(join(out, "study.json"), "utf8"));
    const clips = served.parts.clips;
    expect(clips.first_block).toEqual({ stratify_by: "group" });
    expect(clips.extend_size).toBe(2);
    expect(clips.captions.box).toMatch(/^A box/);
    expect(clips.items.map((i: { group: string }) => i.group).sort()).toEqual(["box", "box", "box", "grid", "grid", "grid"]);
    expect(served.parts.practice.items).toHaveLength(2);
    // practice stays out of the clips and out of the reveal
    const codes: string[] = served.parts.practice.items.map((i: { code: string }) => i.code);
    for (const c of codes) {
      expect(clips.items.map((i: { code: string }) => i.code)).not.toContain(c);
      expect(readFileSync(join(out, "reveal.json"), "utf8")).not.toContain(c);
    }
    expect(JSON.parse(readFileSync(join(out, "reveal.json"), "utf8")).reference.raters).toEqual(["R1"]);
  });
  test("a visitor's blocks are 2, 2, 2, each first block one clip per group", async () => {
    const l = await loadStudy(Y);
    const o = await participantOrder(l.study, "0b8f3c1e-5a2d-4c6b-9e7f-1a2b3c4d5e6f");
    expect(o.blocks.map((b) => b.clips.length)).toEqual([2, 2, 2]);
    const g = new Map(l.study.parts.clips.items.map((i) => [i.code, i.group]));
    expect(new Set(o.blocks[0].clips.map((c) => g.get(c)))).toEqual(new Set(["box", "grid"]));
  });
});
