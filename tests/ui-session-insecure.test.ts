// @vitest-environment jsdom
// The page on a phone over plain http (blindpanel dev --lan) has no crypto.subtle and no
// crypto.randomUUID. Before the fallbacks, mountSession threw on its first line.
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import type { Study } from "../src/core/types.js";
import { mountSession } from "../src/ui/session.js";
import { loadExample } from "./helpers.js";
import { cleanup, stubMedia, track } from "./ui-helpers.js";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
let study: Study;
beforeAll(async () => ({ study } = await loadExample("synthetic")));
beforeEach(stubMedia);

test("a session starts with only getRandomValues: a v4 session, the intro, then the first still", async () => {
  const real = globalThis.crypto;
  vi.stubGlobal("crypto", { getRandomValues: <T extends ArrayBufferView>(a: T) => real.getRandomValues(a as never) as T });
  const el = document.createElement("div");
  document.body.append(el);
  const c = track(mountSession(el, study, { storage: null, reducedMotion: false }));
  await c.ready;
  const { session, kind } = c.getState();
  expect(session).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  expect(kind).toBe("intro");
  el.querySelector<HTMLButtonElement>('[data-bp="start"]')!.click();
  expect(c.getState().kind).toBe("panel");
  expect(el.querySelectorAll("fieldset.bp-q input[type=radio]").length).toBeGreaterThan(0);
});
