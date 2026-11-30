import { describe, expect, test } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as viewers from "../src/viewers/index.js";
import * as schema from "../src/viewers/schema.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));

/** Every file the page bundle would pull in, by relative import (type-only imports are erased by the build). */
function reachable(entry: string, seen = new Set<string>()): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const walk = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    const src = readFileSync(file, "utf8");
    const specs = [...src.matchAll(/^(?:import|export)\s(?!type\b)[^"']*?from\s+["']([^"']+)["']/gm)].map((m) => m[1]);
    out.set(file, specs);
    for (const s of specs) if (s.startsWith(".")) walk(resolve(dirname(file), s.replace(/\.js$/, ".ts")));
  };
  walk(entry);
  return out;
}

describe("the viewers entry point", () => {
  test("is importable in Node, and registering does nothing there", () => {
    expect(typeof viewers.defineViewers).toBe("function");
    expect(() => viewers.defineViewers()).not.toThrow();
    expect(typeof viewers.loadTake).toBe("function");
    expect(typeof viewers.loadTakesIndex).toBe("function");
  });

  test("the page bundle needs no package: no import outside the viewers' own files and the tiny DOM helper", () => {
    const graph = reachable(resolve(root, "src/viewers/index.ts"));
    const bare = [...graph].flatMap(([f, specs]) => specs.filter((s) => !s.startsWith(".")).map((s) => `${f}: ${s}`));
    expect(bare).toEqual([]);
    const files = [...graph.keys()].map((f) => f.slice(root.length + 1)).sort();
    expect(files).toEqual([
      "src/core/text.ts", "src/ui/dom.ts", "src/viewers/cache.ts", "src/viewers/check.ts", "src/viewers/clip-compare.ts", "src/viewers/clock.ts",
      "src/viewers/curve.ts", "src/viewers/index.ts", "src/viewers/scrubber.ts",
    ]);
  });

  test("the schema entry carries the zod schema", () => {
    expect(schema.Take.safeParse({ format: 1, take_id: "a", clip_url: "a.mp4", fps: 24, frames: 1 }).success).toBe(true);
    expect(typeof schema.takeJsonSchema).toBe("function");
  });

  test("package.json exports the three entries, and the build writes what they name", () => {
    for (const k of ["./viewers", "./viewers/schema", "./viewers/style.css"]) expect(pkg.exports[k], k).toBeDefined();
    expect(pkg.exports["./viewers"].import).toBe("./dist/viewers/index.js");
    expect(pkg.exports["./viewers/style.css"]).toBe("./dist/viewers/style.css");
    if (existsSync(resolve(root, "dist"))) {
      // only when the project has been built (npm run build runs before the e2e)
      for (const f of ["dist/viewers/index.js", "dist/viewers/index.d.ts", "dist/viewers/schema.js", "dist/viewers/style.css"])
        expect(existsSync(resolve(root, f)), f).toBe(true);
    }
  });
});
