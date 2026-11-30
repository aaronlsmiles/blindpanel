// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { participantOrder } from "../src/core/order.js";
import { buildSubmission, validateSubmission } from "../src/core/payload.js";
import type { Study } from "../src/core/types.js";
import { mountSession, type CompleteEvent } from "../src/ui/session.js";
import { issues, kitConfig, kitStudy, SESSIONS } from "./kit-helpers.js";
import { cleanup, stubMedia, track } from "./ui-helpers.js";

afterEach(cleanup);
beforeEach(stubMedia);

const G = Array<undefined>(7).fill(undefined); // seven clips
const $ = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const btn = (name: string) => document.querySelector<HTMLButtonElement>(`[data-bp="${name}"]`);

describe("extend_size: schema", () => {
  test("parses with extend: true", () => {
    expect(issues(kitConfig(G, (c) => (c.parts.clips.extend_size = 2)))).toEqual([]);
  });
  test.each([
    ["without extend", (c: any) => { c.parts.clips.extend = false; c.parts.clips.extend_size = 2; }],
    ["zero", (c: any) => (c.parts.clips.extend_size = 0)],
    ["a fraction", (c: any) => (c.parts.clips.extend_size = 1.5)],
  ])("refuses %s", (_n, edit) => {
    expect(issues(kitConfig(G, edit)).some((i) => i.path.startsWith("parts.clips.extend"))).toBe(true);
  });
});

describe("extend_size: order", () => {
  test("blocks of session_size, then extend_size each, the last shorter", async () => {
    const { study } = await kitStudy(G, (c) => (c.parts.clips.extend_size = 2));
    const o = await participantOrder(study, SESSIONS[0]);
    expect(o.blocks.map((b) => b.clips.length)).toEqual([3, 2, 2]);
    expect(o.blocks.flatMap((b) => b.clips)).toEqual(o.clips);
    const odd = await kitStudy(G, (c) => (c.parts.clips.extend_size = 3));
    expect((await participantOrder(odd.study, SESSIONS[0])).blocks.map((b) => b.clips.length)).toEqual([3, 3, 1]);
  });
  test("absent, the rest is one block, as before", async () => {
    const { study } = await kitStudy(G);
    expect(study.parts.clips.extend_size).toBeUndefined();
    expect("extend_size" in study.parts.clips).toBe(false);
    expect((await participantOrder(study, SESSIONS[0])).blocks.map((b) => b.clips.length)).toEqual([3, 4]);
  });
  test("the server accepts each whole-block prefix and refuses a cut in a block", async () => {
    const { study } = await kitStudy(G, (c) => (c.parts.clips.extend_size = 2));
    const session = SESSIONS[1];
    const o = await participantOrder(study, session);
    const answer = (codes: string[]) => Object.fromEntries(codes.map((c) => [c, { drawn: 3, same: 3 }]));
    for (let k = 1; k <= 3; k++) {
      const used = o.blocks.slice(0, k).flatMap((b) => b.clips);
      const sub = buildSubmission(study, { session, order: o, blocks: k, answers: { baseline: {}, clips: answer(used) }, delivery: { autoplay: true, keyboard: false, seconds: 30 } });
      expect(await validateSubmission(study, JSON.parse(JSON.stringify(sub)))).toMatchObject({ ok: true });
    }
    const cut = o.clips.slice(0, 4);
    const bad = buildSubmission(study, { session, order: o, blocks: 2, answers: { baseline: {}, clips: answer(cut) }, delivery: { autoplay: true, keyboard: false, seconds: 30 } });
    bad.order.clips = cut;
    expect(await validateSubmission(study, bad)).toMatchObject({ ok: false, error: "order.clips does not match the order derived from the session" });
  });
});

async function mount(study: Study, opts: Parameters<typeof mountSession>[2] = {}) {
  const el = document.createElement("div");
  document.body.append(el);
  const c = track(mountSession(el, study, { session: SESSIONS[2], storage: null, reducedMotion: false, ...opts }));
  await c.ready;
  return c;
}
async function throughBlock(c: Awaited<ReturnType<typeof mount>>) {
  while (c.getState().kind !== "end") {
    for (const fs of document.querySelectorAll("fieldset.bp-q")) fs.querySelector<HTMLInputElement>('input[value="4"]')!.click();
    btn("next")!.click();
  }
}

describe("extend_size: the session", () => {
  test("each block ends with its own screen, offering to finish or to rate the next block's size", async () => {
    const { study } = await kitStudy(G, (c) => (c.parts.clips.extend_size = 2));
    const c = await mount(study);
    btn("start")!.click();
    await throughBlock(c);
    expect($("h2").textContent).toBe("Done: 3 clips rated");
    expect(btn("extend")!.textContent).toBe("Rate 2 more");
    expect(btn("finish")).toBeTruthy();
    expect(document.body.textContent).toContain("The reference panel rated all 7. You can rate more first if you like.");
    expect(document.body.textContent).not.toContain("raters each did");
    btn("extend")!.click();
    expect($("h2").textContent).toBe("Clip 4 of 5");
    await throughBlock(c);
    expect($("h2").textContent).toBe("Done: 5 clips rated");
    expect(btn("extend")!.textContent).toBe("Rate 2 more");
    btn("extend")!.click();
    await throughBlock(c);
    expect($("h2").textContent).toBe("Done: 7 clips rated");
    expect(btn("extend")).toBeNull();
    expect(document.body.textContent).not.toContain("You can rate more first");
  });
  test("finishing after the second block submits exactly the two finished blocks, and the server accepts it", async () => {
    const { study } = await kitStudy(G, (c) => (c.parts.clips.extend_size = 2));
    const c = await mount(study);
    const done = new Promise<CompleteEvent>((r) => c.on("complete", r));
    btn("start")!.click();
    await throughBlock(c);
    btn("extend")!.click();
    await throughBlock(c);
    btn("finish")!.click();
    const e = await done;
    expect(e.blocks).toBe(2);
    expect(e.submission.order.clips).toHaveLength(5);
    expect(Object.keys(e.submission.answers.clips)).toHaveLength(5);
    expect(await validateSubmission(study, JSON.parse(JSON.stringify(e.submission)))).toMatchObject({ ok: true });
  });
  test("without extend_size, a panel of several keeps its old end-screen line", async () => {
    const { study } = await kitStudy(G);
    const c = await mount(study);
    btn("start")!.click();
    await throughBlock(c);
    expect(btn("extend")!.textContent).toBe("Rate the other 4 clips first");
    expect(document.body.textContent).toContain("The panel's raters each did all 7.");
  });
});
