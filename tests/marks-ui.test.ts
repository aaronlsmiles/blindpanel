// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { validateSubmission } from "../src/core/payload.js";
import type { Study } from "../src/core/types.js";
import { mountSession, type CompleteEvent } from "../src/ui/session.js";
import { kitStudy, SESSIONS, withPractice } from "./kit-helpers.js";
import { cleanup, key, memoryStorage, stubMedia, track } from "./ui-helpers.js";

afterEach(cleanup);
beforeEach(stubMedia);

const G = Array<undefined>(4).fill(undefined);
const MARKS = [
  { id: "snap-slight", label: "Snap at start or end: slight" },
  { id: "snap-big", label: "Snap at start or end: **big**" },
  { id: "standout", label: "Standout" },
  { id: "poor", label: "Poor" },
];
const withMarks = (c: any) => (c.parts.clips.marks = structuredClone(MARKS));

const $ = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const $$ = <T extends Element = HTMLElement>(sel: string) => [...document.querySelectorAll<T>(sel)];
const btn = (name: string) => $<HTMLButtonElement>(`[data-bp="${name}"]`);
const boxes = () => $$<HTMLInputElement>('[data-bp="marks"] input[type=checkbox]');
const ticked = () => boxes().filter((b) => b.checked).map((b) => b.value);
const answer = (v = 4) => $$("fieldset.bp-q").forEach((fs) => fs.querySelector<HTMLInputElement>(`input[value="${v}"]`)!.click());
const tick = (id: string) => boxes().find((b) => b.value === id)!.click();

async function mount(study: Study, o: Parameters<typeof mountSession>[2] = {}) {
  const el = document.createElement("div");
  document.body.append(el);
  const c = track(mountSession(el, study, { session: SESSIONS[1], storage: null, reducedMotion: false, ...o }));
  await c.ready;
  return c;
}
/** from the intro to the first scored clip */
async function toClip(study: Study, o: Parameters<typeof mountSession>[2] = {}) {
  const c = await mount(study, o);
  if (c.getState().kind === "intro") btn("start").click();
  while (c.getState().kind === "practice") {
    answer(3);
    btn("next").click();
  }
  return c;
}
const savedState = (s: Storage) => JSON.parse(s.getItem(s.key(0)!)!);

describe("marks: the page", () => {
  test("a study without marks draws none", async () => {
    const { study } = await kitStudy(G);
    await toClip(study);
    expect($('[data-bp="marks"]')).toBeNull();
    expect($$("input[type=checkbox]").map((b) => b.getAttribute("data-bp"))).toEqual(["shortcuts"]);
  });

  test("native checkboxes under the questions, under the default heading, in the order configured", async () => {
    const { study } = await kitStudy(G, withMarks);
    await toClip(study);
    const group = $<HTMLFieldSetElement>('[data-bp="marks"]');
    expect(group.tagName).toBe("FIELDSET");
    expect(group.querySelector("legend")!.textContent).toBe("Marks, not scored");
    expect(boxes().map((b) => b.value)).toEqual(MARKS.map((m) => m.id));
    expect(boxes().every((b) => b.type === "checkbox" && !b.checked)).toBe(true);
    // each box is named by its own label (bold markers become bold), so a screen reader says "Standout, checkbox"
    expect(boxes().map((b) => b.closest("label")!.textContent)).toEqual(["Snap at start or end: slight", "Snap at start or end: big", "Standout", "Poor"]);
    expect(boxes()[1].closest("label")!.querySelector("strong")!.textContent).toBe("big");
    // after the last question, before the navigation
    const screen = [...$(".bp-screen").children];
    const at = screen.indexOf(group);
    expect(at).toBeGreaterThan(screen.map((e) => e.classList.contains("bp-q")).lastIndexOf(true));
    expect(at).toBeLessThan(screen.findIndex((e) => e.classList.contains("bp-nav")));
  });

  test("it is not a question: not a bp-q, not inside one; a configured heading is used", async () => {
    const { study } = await kitStudy(G, (c) => { withMarks(c); c.parts.clips.marks_heading = "Tick if it applies"; });
    await toClip(study);
    expect($('[data-bp="marks"]').classList.contains("bp-q")).toBe(false);
    expect($('[data-bp="marks"]').closest("fieldset.bp-q")).toBeNull();
    expect($$("fieldset.bp-q")).toHaveLength(2);
    expect($('[data-bp="marks"] legend').textContent).toBe("Tick if it applies");
  });

  test("ticking toggles, is kept going Back and Next, and never counts as an answer", async () => {
    const { study } = await kitStudy(G, withMarks);
    const c = await toClip(study);
    tick("standout");
    tick("snap-big");
    expect(ticked()).toEqual(["snap-big", "standout"]);
    expect(btn("next").disabled).toBe(true);
    answer(4);
    expect(btn("next").disabled).toBe(false);
    btn("next").click();
    expect(ticked()).toEqual([]);
    tick("poor");
    btn("back").click();
    expect(ticked()).toEqual(["snap-big", "standout"]);
    tick("standout");
    expect(ticked()).toEqual(["snap-big"]);
    btn("next").click();
    expect(ticked()).toEqual(["poor"]);
    expect(c.getState().kind).toBe("clip");
  });

  test("a reload keeps them", async () => {
    const { study } = await kitStudy(G, withMarks);
    const storage = memoryStorage();
    const first = await toClip(study, { storage });
    tick("poor");
    tick("standout");
    first.destroy();
    const again = await mount(study, { storage });
    expect(again.getState().kind).toBe("clip");
    expect(ticked()).toEqual(["standout", "poor"]);
    expect(Object.values(savedState(storage).marks)).toEqual([["standout", "poor"]]);
  });

  test("1-5 still answer the questions with a checkbox focused; Space and Enter act on the box only", async () => {
    const { study } = await kitStudy(G, withMarks);
    const c = await toClip(study);
    const box = boxes()[2];
    box.focus();
    key(box, "2");
    key(box, "4");
    expect($$("fieldset.bp-q").map((f) => f.querySelector<HTMLInputElement>("input:checked")!.value)).toEqual(["2", "4"]);
    expect(ticked()).toEqual([]);
    const play = HTMLMediaElement.prototype.play as unknown as ReturnType<typeof vi.fn>;
    play.mockClear();
    key(box, " ");
    expect(play).not.toHaveBeenCalled();
    key(box, "Enter");
    expect(c.getState().kind).toBe("clip");
  });

  test("practice never shows marks", async () => {
    const { study } = await kitStudy(G, (c) => { withMarks(c); withPractice(c); });
    const c = await mount(study);
    btn("start").click();
    expect(c.getState().kind).toBe("practice");
    expect($('[data-bp="marks"]')).toBeNull();
    answer(3);
    btn("next").click();
    expect(c.getState().kind).toBe("clip");
    expect($('[data-bp="marks"]')).not.toBeNull();
  });
});

describe("marks: the submission", () => {
  async function finish(study: Study, tickEach: (n: number) => string[], o: Parameters<typeof mountSession>[2] = {}) {
    const c = await toClip(study, o);
    const events: CompleteEvent[] = [];
    c.on("complete", (e) => events.push(e));
    let n = 0;
    while (c.getState().kind !== "end") {
      answer(3 + (n % 2));
      for (const id of tickEach(n++)) tick(id);
      btn("next").click();
    }
    btn("finish").click();
    return events[0];
  }

  test("carries what was ticked, by clip code, and the server accepts it", async () => {
    const { study } = await kitStudy(G, withMarks);
    const { submission } = await finish(study, (n) => (n === 0 ? ["poor", "snap-slight"] : []));
    expect(submission.marks).toEqual({ clips: { [submission.order.clips[0]]: ["snap-slight", "poor"] } });
    expect(await validateSubmission(study, JSON.parse(JSON.stringify(submission)))).toMatchObject({ ok: true });
  });

  test("has no marks key when nothing was ticked, or when a tick was undone", async () => {
    const { study } = await kitStudy(G, withMarks);
    expect((await finish(study, () => [])).submission).not.toHaveProperty("marks");
    cleanup();
    expect((await finish(study, () => ["poor", "poor"])).submission).not.toHaveProperty("marks");
  });

  test("marks for a clip outside the finished blocks, or for an id the study no longer has, are left out", async () => {
    const { study } = await kitStudy(G, withMarks);
    const storage = memoryStorage();
    const first = await toClip(study, { storage });
    const saved = savedState(storage);
    saved.marks = { zzzzzz: ["poor"], ...saved.marks };
    storage.setItem(storage.key(0)!, JSON.stringify(saved));
    first.destroy();
    const { submission } = await finish(study, (n) => (n === 0 ? ["standout"] : []), { storage });
    expect(submission.marks).toEqual({ clips: { [submission.order.clips[0]]: ["standout"] } });
    expect(JSON.stringify(submission)).not.toContain("zzzzzz");
  });
});
