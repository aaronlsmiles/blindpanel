import { describe, expect, test } from "vitest";
import { loadExample } from "./helpers.js";

describe("study.json says when the reference is one rater", () => {
  test("only then: a panel of several leaves study.json as it was", async () => {
    expect("single_reference" in (await loadExample("synthetic")).study).toBe(false);
    expect((await loadExample("stilldrawn")).study.single_reference).toBeUndefined();
  });
  test("a one-rater reference sets it", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const { loadStudy } = await import("../src/cli/load.js");
    const l = await loadStudy(join(import.meta.dirname, "../examples/rating-kit/study.yaml"));
    expect(l.study.single_reference).toBe(true);
    expect(readFileSync(join(l.dir, "reference/ratings-R1.json"), "utf8")).toContain("R1");
  });
});
