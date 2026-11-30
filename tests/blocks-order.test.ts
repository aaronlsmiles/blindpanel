import { join } from "node:path";
import { describe, expect, test } from "vitest";
import vectors from "./fixtures/order-vectors.json" with { type: "json" };
import { loadStudy } from "../src/cli/load.js";
import { verify } from "../src/cli/verify.js";
import { splitBlocks } from "../src/core/order.js";

describe("blocks match the Python reference", () => {
  test("there are vectors, with and without extend_size", () => {
    expect(vectors.blocks.length).toBeGreaterThanOrEqual(14);
    expect(vectors.blocks.some((v) => v.extend_size === null)).toBe(true);
    expect(vectors.blocks.some((v) => v.extend_size !== null)).toBe(true);
  });
  test.each(vectors.blocks.map((v, i) => [i, v] as const))("vector %i", (_i, v) => {
    expect(splitBlocks(v.order, v.session_size, v.extend, v.extend_size ?? undefined)).toEqual(v.blocks);
  });
});

describe("verify checks the blocks", () => {
  const EX = (n: string) => join(import.meta.dirname, "../examples", n, "study.yaml");
  const named = async (n: string) => (await verify(await loadStudy(EX(n)))).filter((c) => c.name.startsWith("blocks are") || c.name === "the session is one block");
  test("extend_size: session_size, then extend_size each", async () => {
    expect(await named("rating-kit")).toEqual([{ name: "blocks are session_size, then extend_size each, the last shorter", ok: true }]);
  });
  test("the old two-block cut without extend_size", async () => {
    expect(await named("synthetic")).toEqual([{ name: "blocks are session_size, then the rest", ok: true }]);
  });
});
