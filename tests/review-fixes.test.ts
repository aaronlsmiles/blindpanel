// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { mountSession, type CompleteEvent } from "../src/ui/session.js";
import { kitStudy, SESSIONS, withPractice } from "./kit-helpers.js";
import { cleanup, key, stubMedia, track } from "./ui-helpers.js";

afterEach(cleanup);
beforeEach(stubMedia);
const G = Array<undefined>(4).fill(undefined);
const btn = (name: string) => document.querySelector<HTMLButtonElement>(`[data-bp="${name}"]`);
const click = (v = 4) => document.querySelectorAll("fieldset.bp-q").forEach((fs) => fs.querySelector<HTMLInputElement>(`input[value="${v}"]`)!.click());

async function mount(study: Parameters<typeof mountSession>[1]) {
  const el = document.createElement("div");
  document.body.append(el);
  const c = track(mountSession(el, study, { session: SESSIONS[1], storage: null, reducedMotion: false }));
  await c.ready;
  return { c, el };
}

describe("practice leaves no trace in delivery", () => {
  test("keys used only in practice: the submission says keyboard false", async () => {
    const { study } = await kitStudy(G, (c) => { withPractice(c); c.parts.clips.extend = false; c.parts.clips.session_size = 3; });
    const { c, el } = await mount(study);
    const done = new Promise<CompleteEvent>((r) => c.on("complete", r));
    btn("start")!.click();
    expect(c.getState().kind).toBe("practice");
    key(el.firstElementChild!, "4");
    key(el.firstElementChild!, "4");
    key(el.firstElementChild!, "Enter");
    expect(c.getState().kind).toBe("clip");
    expect(c.getState().keyboardUsed).toBe(false);
    while (c.getState().kind === "clip") { click(3); btn("next")!.click(); }
    btn("finish")!.click();
    expect((await done).submission.delivery.keyboard).toBe(false);
  });
  test("keys used on a scored clip still count", async () => {
    const { study } = await kitStudy(G, (c) => { withPractice(c); c.parts.clips.extend = false; c.parts.clips.session_size = 3; });
    const { c, el } = await mount(study);
    btn("start")!.click();
    click(); btn("next")!.click();
    key(el.firstElementChild!, "4");
    expect(c.getState().keyboardUsed).toBe(true);
  });
  test("Shift+Enter from the first scored step does not re-enter practice", async () => {
    const { study } = await kitStudy(G, (c) => withPractice(c));
    const { c, el } = await mount(study);
    btn("start")!.click();
    click(); btn("next")!.click();
    expect(c.getState().kind).toBe("clip");
    key(el.firstElementChild!, "Enter", { shiftKey: true });
    expect(c.getState().kind).toBe("clip");
  });
});
