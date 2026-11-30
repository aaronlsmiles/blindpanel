import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { parse } from "yaml";
import { compile } from "../src/core/compile.js";
import { StudyConfig } from "../src/core/schema.js";

// A locked study's wording hash: if this changes, every lock made with it fails `blindpanel verify`.
test("a locked instrument-2 study keeps its wording hash", async () => {
  const dir = join(import.meta.dirname, "fixtures");
  const c = StudyConfig.parse(parse(readFileSync(join(dir, "motion-bench-instrument2.yaml"), "utf8")));
  const out = await compile(c, { readText: () => "", listDir: () => [] });
  expect(out.lock).toEqual({ instrument: "2", text_sha256: "82fef99f43372046561eddbbf411650792a6be75894633126942c6f70f8e8347" });
});
