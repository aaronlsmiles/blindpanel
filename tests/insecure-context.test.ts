// A page opened from a plain-http LAN address (blindpanel dev --lan, on a phone) is not a
// secure context, so the browser gives it no crypto.subtle and no crypto.randomUUID; only
// getRandomValues. These tests take both away and check the visitor order, the session id
// and a whole submission come out as they do with them.
import { createHash, randomBytes } from "node:crypto";
import { afterEach, describe, expect, test, vi } from "vitest";
import vectors from "./fixtures/order-vectors.json" with { type: "json" };
import { participantOrder } from "../src/core/order.js";
import { buildSubmission, validateSubmission } from "../src/core/payload.js";
import { rngFor, sha256, shuffle } from "../src/core/rng.js";
import { derivedSession, randomUuid } from "../src/core/session-id.js";
import { sha256Js } from "../src/core/sha256.js";
import { loadExample } from "./helpers.js";

const real = globalThis.crypto;
/** What an insecure context leaves: getRandomValues and nothing else. */
const insecure = () =>
  vi.stubGlobal("crypto", { getRandomValues: <T extends ArrayBufferView>(a: T) => real.getRandomValues(a as never) as T });
afterEach(() => vi.unstubAllGlobals());

const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
const UUID4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("sha256Js", () => {
  test.each([
    ["", "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"],
    ["abc", "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"],
    ["abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq", "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1"],
    ["a".repeat(1_000_000), "cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0"],
  ])("FIPS 180-4 example %#", (text, digest) => {
    expect(hex(sha256Js(new TextEncoder().encode(text)))).toBe(digest);
  });

  test("matches node:crypto at every length from 0 to 300 bytes (all the padding cases)", () => {
    for (let n = 0; n <= 300; n++) {
      const b = randomBytes(n);
      expect(hex(sha256Js(new Uint8Array(b))), `length ${n}`).toBe(createHash("sha256").update(b).digest("hex"));
    }
  });
});

describe("without crypto.subtle", () => {
  test("sha256 falls back and gives the same digest, for multi-byte text too", async () => {
    const texts = ["demo:clips:00000000-0000-4000-8000-000000000000", "Größe · 大きさ · 🎞️", ""];
    const withSubtle = await Promise.all(texts.map(sha256));
    insecure();
    expect(globalThis.crypto.subtle).toBeUndefined();
    expect((await Promise.all(texts.map(sha256))).map(hex)).toEqual(withSubtle.map(hex));
  });

  test("the seeded shuffle still matches the Python reference vectors", async () => {
    insecure();
    const rng = await rngFor(vectors.next.key);
    expect(Array.from({ length: 10 }, () => rng.next())).toEqual(vectors.next.values);
    for (const { key, items, order } of vectors.vectors) expect(await shuffle(items, key)).toEqual(order);
  });

  test("a derived session is unchanged", async () => {
    const key = "20260101:example-study:session:slot-1";
    const before = await derivedSession(key);
    insecure();
    expect(await derivedSession(key)).toBe(before);
  });
});

describe("without crypto.randomUUID", () => {
  test("randomUuid builds a random version-4 UUID from getRandomValues", () => {
    insecure();
    expect(globalThis.crypto.randomUUID).toBeUndefined();
    const ids = Array.from({ length: 50 }, randomUuid);
    for (const id of ids) expect(id).toMatch(UUID4);
    expect(new Set(ids).size).toBe(50);
  });
  test("with randomUUID present, randomUuid is randomUUID", () => {
    const spy = vi.spyOn(globalThis.crypto, "randomUUID");
    expect(randomUuid()).toMatch(UUID4);
    expect(spy).toHaveBeenCalledOnce();
  });
});

test("a whole submission built without either passes the server's check (which has both)", async () => {
  const { study } = await loadExample("synthetic");
  insecure();
  const session = randomUuid();
  const order = await participantOrder(study, session);
  const b = order.blocks[0];
  const sub = buildSubmission(study, {
    session, order, blocks: 1,
    answers: {
      baseline: Object.fromEntries(b.baseline.map((p) => [p, { drawing: 3 }])),
      clips: Object.fromEntries(b.clips.map((c) => [c, { look: 2, same: 4 }])),
    },
    delivery: { autoplay: false, keyboard: false, seconds: 30 },
  });
  vi.unstubAllGlobals();
  expect(globalThis.crypto.subtle).toBeDefined();
  expect((await validateSubmission(study, JSON.parse(JSON.stringify(sub)))).ok).toBe(true);
});
