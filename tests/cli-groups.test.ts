import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import { parse, stringify } from "yaml";
import { exportRows } from "../src/cli/data.js";
import { loadStudy, type Loaded } from "../src/cli/load.js";
import { main } from "../src/cli/main.js";
import { buildSite } from "../src/cli/site.js";
import { groupsTogether, verify, type Check } from "../src/cli/verify.js";
import { participantOrder } from "../src/core/order.js";
import type { Row } from "../src/server/stores/types.js";

const EX = join(import.meta.dirname, "../examples/synthetic");
const tmp = mkdtempSync(join(tmpdir(), "bp-groups-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
const failed = (cs: Check[]) => cs.filter((c) => !c.ok).map((c) => c.name);
const TOGETHER = "grouped orders keep each group's clips together";

/** a copy of examples/synthetic, grouped by still: the two box clips in one group, the grid clip in another */
async function groupedCopy(groups: Record<string, string> = { "box-still_engine-alpha": "box", "box-drift_engine-beta": "box", "grid-blur_engine-gamma": "grid" }) {
  const dir = mkdtempSync(join(tmp, "study-"));
  cpSync(EX, dir, { recursive: true });
  const y = join(dir, "study.yaml");
  const c = parse(readFileSync(y, "utf8"));
  Object.assign(c.parts.clips, { grouped: true, extend: false, session_size: 3 });
  for (const x of c.items.clips) x.group = groups[x.id];
  writeFileSync(y, stringify(c));
  return { dir, y, l: await loadStudy(y) };
}

async function row(l: Loaded, n: number): Promise<Row> {
  const session = `00000000-0000-4000-8000-00000000000${n}`;
  const o = await participantOrder(l.study, session);
  return {
    study: l.study.id, instrument: l.study.instrument, session,
    order: { baseline: o.blocks[0].baseline, clips: o.blocks[0].clips },
    answers: {
      baseline: Object.fromEntries(o.blocks[0].baseline.map((p) => [p, { drawing: 4 }])),
      clips: Object.fromEntries(o.clips.map((c, i) => [c, { look: i + 1, same: 3 }])),
    },
    delivery: { autoplay: true, keyboard: false, duration_s: 30, ui: "t" }, flags: [], received_day: "2026-11-26",
  };
}

describe("a grouped study through the CLI", () => {
  test("validate, build and verify pass, and verify checks that every group stays together", async () => {
    const { dir, y, l } = await groupedCopy();
    expect(await main(["validate", y])).toBe(0);
    const out = buildSite(l, join(dir, "site"));
    const cs = await verify(l, { dist: out });
    expect(failed(cs)).toEqual([]);
    expect(cs.find((c) => c.name === TOGETHER)).toEqual({ name: TOGETHER, ok: true });
    const served = JSON.parse(readFileSync(join(out, "study.json"), "utf8"));
    expect(served.parts.clips.grouped).toBe(true);
    expect(served.parts.clips.items.map((i: { group: string }) => i.group).sort()).toEqual(["box", "box", "grid"]);
  });
  test("a study without groups has no such check", async () => {
    const l = await loadStudy(join(EX, "study.yaml"));
    expect((await verify(l)).map((c) => c.name)).not.toContain(TOGETHER);
  });
  test("a group label naming a banned model is caught by the study.json scan", async () => {
    const { l } = await groupedCopy({ "box-still_engine-alpha": "engine-alpha", "box-drift_engine-beta": "box", "grid-blur_engine-gamma": "grid" });
    expect(failed(await verify(l))).toContain("no banned term in study.json");
  });
  test("the together check itself fails a split order (its negative control)", () => {
    const g = new Map([["a", "x"], ["b", "y"], ["c", "x"]]);
    expect(groupsTogether(["a", "c", "b"], g)).toBe(true);
    expect(groupsTogether(["b", "a", "c"], g)).toBe(true);
    expect(groupsTogether(["a", "b", "c"], g)).toBe(false);
  });
  test("export lists each visitor's answers in the grouped order they saw", async () => {
    const { dir, l } = await groupedCopy();
    const rs = [await row(l, 1), await row(l, 2)];
    const out = join(dir, "export");
    expect(exportRows(l, rs, out)).toBe(2);
    const v = JSON.parse(readFileSync(join(out, "ratings-V0001.json"), "utf8"));
    expect(v.ratings.map((r: { clip: string }) => r.clip)).toEqual(rs[0].order.clips.map((c) => l.refs.clips[c]));
    expect(v.ratings.map((r: { look: number }) => r.look)).toEqual([1, 2, 3]);
    const refs = v.ratings.map((r: { clip: string }) => r.clip);
    // c01 and c02 share the box still's group: they sit next to each other
    expect(Math.abs(refs.indexOf("c01") - refs.indexOf("c02"))).toBe(1);
  });
});
