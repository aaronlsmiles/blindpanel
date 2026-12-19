import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import { exportRows, report } from "../src/cli/data.js";
import type { Loaded } from "../src/cli/load.js";
import type { Row } from "../src/server/stores/types.js";
import { loadExample } from "./helpers.js";

const tmp = mkdtempSync(join(tmpdir(), "bp-marks-export-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const MARKS = [
  { id: "snap-big", label: "Snap at start or end: **big**" },
  { id: "standout", label: "Standout, with a comma" },
];

async function setup() {
  const c = (await loadExample("synthetic", (y) => (y.parts.clips.marks = MARKS))) as unknown as Loaded;
  const [a, b] = c.study.parts.clips.items.map((i) => i.code);
  const row = (n: number, marks?: Row["marks"]): Row => ({
    study: "synthetic", instrument: "1", session: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    order: { baseline: [], clips: [a, b] },
    answers: { baseline: {}, clips: { [a]: { look: 4, same: 3 }, [b]: { look: 2, same: 5 } } },
    ...(marks ? { marks } : {}),
    delivery: { autoplay: true, keyboard: false, duration_s: 60, ui: "t" }, flags: [], received_day: "2026-12-19",
  });
  return { c, a, b, row };
}

describe("export with marks", () => {
  test("the visitor's file lists marks by the clip's ref, and marks.csv has one line per tick", async () => {
    const { c, a, b, row } = await setup();
    const out = join(tmp, "with");
    expect(exportRows(c, [row(1, { clips: { [b]: ["standout", "snap-big"] } }), row(2)], out)).toBe(2);
    const refOf = (code: string) => c.refs.clips[code];
    const v1 = JSON.parse(readFileSync(join(out, "ratings-V0001.json"), "utf8"));
    expect(v1.marks).toEqual({ [refOf(b)]: ["standout", "snap-big"] });
    expect(v1.ratings).toHaveLength(2);
    expect(v1.ratings.every((r: object) => !("marks" in r))).toBe(true);
    expect(JSON.parse(readFileSync(join(out, "ratings-V0002.json"), "utf8"))).not.toHaveProperty("marks");
    const csv = readFileSync(join(out, "marks.csv"), "utf8").trimEnd().split("\n");
    expect(csv).toEqual([
      "visitor,instrument,position,item,mark,label",
      `V0001,1,2,${refOf(b)},standout,"Standout, with a comma"`,
      `V0001,1,2,${refOf(b)},snap-big,Snap at start or end: big`,
    ]);
    // the scores are exactly the scores: no mark leaks into ratings.csv
    expect(readFileSync(join(out, "ratings.csv"), "utf8")).not.toMatch(/standout|snap/);
    expect(refOf(a)).toBeTruthy();
  });

  test("without any marks the export is the files it always wrote", async () => {
    const { c, row } = await setup();
    const out = join(tmp, "without");
    exportRows(c, [row(1), row(2)], out);
    expect(readdirSync(out).sort()).toEqual(["ratings-V0001.json", "ratings-V0002.json", "ratings.csv"]);
    expect(Object.keys(JSON.parse(readFileSync(join(out, "ratings-V0001.json"), "utf8")))).toEqual(["rater", "instrument", "ratings", "baseline", "flags"]);
  });

  test("the report is the same with and without marks", async () => {
    const { c, b, row } = await setup();
    const plain = [row(1), row(2), row(3)];
    const ticked = [row(1, { clips: { [b]: ["poor"] } }), row(2), row(3, { clips: { [b]: ["standout"] } })];
    expect(report(c, ticked)).toBe(report(c, plain));
  });
});
