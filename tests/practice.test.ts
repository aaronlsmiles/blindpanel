// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { participantOrder } from "../src/core/order.js";
import { buildSubmission, validateSubmission } from "../src/core/payload.js";
import { instrumentText, textHash } from "../src/core/lock.js";
import { mountSession, type CompleteEvent } from "../src/ui/session.js";
import { mountResults } from "../src/ui/results.js";
import { issues, kitConfig, kitStudy, PRACTICE_SHA, SESSIONS, withPractice } from "./kit-helpers.js";
import { cleanup, memoryStorage, stubMedia, track } from "./ui-helpers.js";

afterEach(cleanup);
beforeEach(stubMedia);

const G = Array<undefined>(4).fill(undefined);
const two = [
  { id: "warm-up", reference: "panel-a", file: "warm-up.mp4", sha256: PRACTICE_SHA },
  { id: "warm-up-2", reference: "panel-b", file: "warm-up-2.mp4", sha256: PRACTICE_SHA },
];
const $ = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const btn = (name: string) => document.querySelector<HTMLButtonElement>(`[data-bp="${name}"]`);
const answer = (v = 4) => document.querySelectorAll("fieldset.bp-q").forEach((fs) => fs.querySelector<HTMLInputElement>(`input[value="${v}"]`)!.click());

describe("practice: schema", () => {
  test("parses", () => {
    expect(issues(kitConfig(G, (c) => withPractice(c, two)))).toEqual([]);
  });
  test.each([
    ["an id equal to a clip id", (c: any) => (c.items.practice[0].id = "clip-1"), "items.practice.0.id", /practice id clip-1 is also a clip or panel id/],
    ["an id equal to a panel id", (c: any) => (c.items.practice[0].id = "panel-b"), "items.practice.0.id", /practice id panel-b is also a clip or panel id/],
    ["a duplicate practice id", (c: any) => (c.items.practice[1].id = "warm-up"), "items.practice", /duplicate practice id warm-up/],
    ["a reference that is no panel", (c: any) => (c.items.practice[0].reference = "nope"), "items.practice.0.reference", /no panel named nope/],
    ["a missing sha256", (c: any) => delete c.items.practice[0].sha256, "items.practice.0.sha256", /./],
    ["a malformed sha256", (c: any) => (c.items.practice[0].sha256 = "abc"), "items.practice.0.sha256", /64 lower-case hex/],
    ["a local item without a file", (c: any) => delete c.items.practice[0].file, "items.practice.0.file", /local media need a file/],
    ["items without the part", (c: any) => delete c.parts.practice, "items.practice", /parts\.practice/],
    ["the part without items", (c: any) => delete c.items.practice, "parts.practice", /items\.practice/],
    ["a group nothing uses", (c: any) => (c.items.practice[0].group = "g"), "items.practice.0.group", /no effect/],
  ])("refuses %s, at its path", (_n, edit, path, message) => {
    expect(issues(kitConfig(G, (c) => { withPractice(c, two); edit(c); }))).toContainEqual({ path, message: expect.stringMatching(message) });
  });
  test("with captions, a practice item's group needs a caption, and counts as used", () => {
    const base = (c: any) => {
      for (const [i, x] of c.items.clips.entries()) x.group = i < 2 ? "north" : "south";
      c.parts.clips.captions = { north: "N.", south: "S." };
      withPractice(c, [{ ...two[0], group: "east" }]);
    };
    expect(issues(kitConfig(G, base))).toContainEqual({ path: "parts.clips.captions", message: expect.stringMatching(/group east has no caption/) });
    expect(issues(kitConfig(G, (c) => { base(c); c.parts.clips.captions.east = "E."; }))).toEqual([]);
    expect(issues(kitConfig(G, (c) => { base(c); c.items.practice[0].group = "south"; }))).toEqual([]);
  });
});

describe("practice: compile", () => {
  test("practice has its own part, its own opaque codes, and media like a clip", async () => {
    const plain = await kitStudy(G);
    const c = await kitStudy(G, (x) => withPractice(x, two));
    const p = c.study.parts.practice!;
    expect(p.intro).toEqual(["A **practice** round first."]);
    expect(p.items).toHaveLength(2);
    const codes = p.items.map((i) => i.code);
    for (const code of codes) {
      expect(code).toMatch(/^x[0-9a-z]{5}$/);
      expect(c.study.parts.clips.items.map((i) => i.code)).not.toContain(code);
      expect(c.study.panels.map((i) => i.code)).not.toContain(code);
    }
    expect(p.items.map((i) => i.video)).toEqual(codes.map((code) => `media/${code}.mp4`));
    expect(c.media).toContainEqual({ from: "media/warm-up.mp4", to: `media/${codes[0]}.mp4` });
    expect(c.checks).toContainEqual({ url: `media/${codes[0]}.mp4`, local: "media/warm-up.mp4", sha256: PRACTICE_SHA });
    // the scored clips are untouched
    expect(c.study.parts.clips.items).toEqual(plain.study.parts.clips.items);
    expect(c.study.parts.clips.session_size).toBe(plain.study.parts.clips.session_size);
  });
  test("a study without practice has no practice key, and its hash is untouched", async () => {
    const plain = await kitStudy(G);
    expect("practice" in plain.study.parts).toBe(false);
    expect(JSON.stringify(instrumentText(plain.study))).not.toContain("practice");
  });
  test("no practice code is in the participant order, the reveal or the reference refs", async () => {
    const c = await kitStudy(G, (x) => withPractice(x, two));
    const codes = c.study.parts.practice!.items.map((i) => i.code);
    for (const s of SESSIONS) {
      const o = JSON.stringify(await participantOrder(c.study, s));
      for (const code of codes) expect(o).not.toContain(code);
    }
    for (const code of codes) {
      expect(JSON.stringify(c.reveal)).not.toContain(code);
      expect(JSON.stringify(c.refs)).not.toContain(code);
    }
  });
  test("the practice wording, each clip's sha256 and group are inside the lock", async () => {
    const hash = async (edit: (c: any) => void) => (await kitStudy(G, (c) => { withPractice(c, two); edit(c); })).lock.text_sha256;
    const a = await hash(() => {});
    expect(await hash((c) => (c.parts.practice.intro = ["A different round first."]))).not.toBe(a);
    expect(await hash((c) => (c.items.practice[1].sha256 = "cd".repeat(32)))).not.toBe(a);
    expect(await hash((c) => (c.items.practice[0].file = "other.mp4"))).toBe(a); // a file name is not wording
    expect(await hash(() => {})).toBe(a);
    expect(a).not.toBe((await kitStudy(G)).lock.text_sha256);
    const withGroup = await kitStudy(G, (c) => {
      for (const [i, x] of c.items.clips.entries()) x.group = i < 2 ? "north" : "south";
      c.parts.clips.captions = { north: "N.", south: "S." };
      withPractice(c, [{ ...two[0] }]);
    });
    const regrouped = await kitStudy(G, (c) => {
      for (const [i, x] of c.items.clips.entries()) x.group = i < 2 ? "north" : "south";
      c.parts.clips.captions = { north: "N.", south: "S." };
      withPractice(c, [{ ...two[0], group: "south" }]);
    });
    expect(regrouped.lock.text_sha256).not.toBe(withGroup.lock.text_sha256);
    expect(await textHash(instrumentText({ ...regrouped.study, parts: { ...regrouped.study.parts, practice: { intro: ["A **practice** round first."], items: [{ sha256: PRACTICE_SHA, group: "south" }] } } }))).toBe(regrouped.lock.text_sha256);
  });
});

describe("practice: the reference panel's file is inside the lock", () => {
  const PANEL = "cd".repeat(32);
  const hash = async (practice: boolean, panelSha: string) =>
    (await kitStudy(G, (c) => {
      if (practice) withPractice(c);
      c.items.panels[0].sha256 = panelSha;
    })).lock.text_sha256;
  test("changing a practice item's panel changes the hash; without practice the panel is not wording", async () => {
    expect(await hash(true, PANEL)).not.toBe(await hash(true, "ef".repeat(32)));
    expect(await hash(false, PANEL)).toBe(await hash(false, "ef".repeat(32)));
  });
});

describe("practice: the server", () => {
  test("a payload carrying a practice code is refused with 400", async () => {
    const { study } = await kitStudy(G, (c) => withPractice(c, two));
    const session = SESSIONS[0];
    const o = await participantOrder(study, session);
    const code = study.parts.practice!.items[0].code;
    const clips = Object.fromEntries(o.blocks[0].clips.map((x) => [x, { drawn: 3, same: 3 }]));
    const good = buildSubmission(study, { session, order: o, blocks: 1, answers: { baseline: {}, clips }, delivery: { autoplay: true, keyboard: false, seconds: 30 } });
    expect(await validateSubmission(study, JSON.parse(JSON.stringify(good)))).toMatchObject({ ok: true });
    const asAnswer = JSON.parse(JSON.stringify(good));
    asAnswer.answers.clips[code] = { drawn: 3, same: 3 };
    expect(await validateSubmission(study, asAnswer)).toMatchObject({ ok: false, status: 400 });
    const inOrder = JSON.parse(JSON.stringify(good));
    inOrder.order.clips = [code, ...inOrder.order.clips];
    inOrder.answers.clips[code] = { drawn: 3, same: 3 };
    expect(await validateSubmission(study, inOrder)).toMatchObject({ ok: false, status: 400 });
    const inBaseline = JSON.parse(JSON.stringify(good));
    inBaseline.order.baseline = [code];
    inBaseline.answers.baseline = { [code]: { still: 3 } };
    expect(await validateSubmission(study, inBaseline)).toMatchObject({ ok: false, status: 400 });
  });
});

async function mount(study: Parameters<typeof mountSession>[1], o: Parameters<typeof mountSession>[2] = {}) {
  const el = document.createElement("div");
  document.body.append(el);
  const c = track(mountSession(el, study, { session: SESSIONS[1], storage: null, reducedMotion: false, ...o }));
  await c.ready;
  return c;
}

describe("practice: the page", () => {
  test("practice comes after the study intro and before the first scored clip, marked, with the clip questions", async () => {
    const { study } = await kitStudy(G, (c) => withPractice(c, two));
    const c = await mount(study);
    // the study intro (and so parts.clips.intro, and the privacy note) comes first
    expect($("h2").textContent).toBe(study.title);
    expect(document.body.textContent).toContain("Now the clips.");
    btn("start")!.click();
    expect($("h2").textContent).toBe("Practice 1 of 2");
    expect($("[data-bp=practice]").textContent).toMatch(/Practice/);
    expect($(".bp").textContent).toContain("A practice round first.");
    expect($("video").getAttribute("src")).toBe(`media/${study.parts.practice!.items[0].code}.mp4`);
    expect(document.querySelectorAll("fieldset.bp-q")).toHaveLength(2);
    expect(btn("back")!.disabled).toBe(true);
    expect(btn("next")!.disabled).toBe(true);
    answer();
    btn("next")!.click();
    expect($("h2").textContent).toBe("Practice 2 of 2");
    expect($(".bp").textContent).not.toContain("A practice round first.");
    answer(2);
    btn("next")!.click();
    expect($("h2").textContent).toBe("Clip 1 of 3");
    expect($("[data-bp=practice]")).toBeNull();
    // the scored part cannot be left backwards into practice
    expect(btn("back")!.disabled).toBe(true);
    expect(c.getState().kind).toBe("clip");
  });

  test("practice answers live in memory only: not in storage, getState, the complete event or the submission", async () => {
    const { study } = await kitStudy(G, (c) => { withPractice(c, two); c.parts.clips.extend = false; c.parts.clips.session_size = 3; });
    const storage = memoryStorage();
    const c = await mount(study, { storage });
    const done = new Promise<CompleteEvent>((r) => c.on("complete", r));
    const codes = study.parts.practice!.items.map((i) => i.code);
    btn("start")!.click();
    while (c.getState().kind === "practice") { answer(5); btn("next")!.click(); }
    const seen = () => JSON.stringify([...Array(storage.length).keys()].map((i) => storage.getItem(storage.key(i)!)));
    for (const code of codes) { expect(seen()).not.toContain(code); expect(JSON.stringify(c.getState())).not.toContain(code); }
    expect(c.getState().practice_done).toBe(true);
    while (c.getState().kind === "clip") { answer(3); btn("next")!.click(); }
    for (const code of codes) expect(seen()).not.toContain(code);
    btn("finish")!.click();
    const e = await done;
    for (const code of codes) expect(JSON.stringify(e)).not.toContain(code);
    expect(Object.keys(e.submission.answers.clips)).toHaveLength(3);
    expect(Object.values(e.submission.answers.clips).every((a) => a.drawn === 3)).toBe(true);
    expect(await validateSubmission(study, JSON.parse(JSON.stringify(e.submission)))).toMatchObject({ ok: true });
  });

  test("a reload mid-practice restarts practice; once practice is done a reload resumes at the clips", async () => {
    const { study } = await kitStudy(G, (c) => withPractice(c, two));
    const storage = memoryStorage();
    let c = await mount(study, { storage });
    btn("start")!.click();
    answer(5);
    btn("next")!.click();
    expect($("h2").textContent).toBe("Practice 2 of 2");
    c.destroy();
    c = await mount(study, { storage });
    expect($("h2").textContent).toBe("Practice 1 of 2");
    expect(btn("next")!.disabled).toBe(true); // the earlier practice answer is gone
    answer(); btn("next")!.click(); answer(); btn("next")!.click();
    expect($("h2").textContent).toBe("Clip 1 of 3");
    answer(); btn("next")!.click();
    c.destroy();
    c = await mount(study, { storage });
    expect($("h2").textContent).toBe("Clip 2 of 3");
    const saved = JSON.parse(storage.getItem(storage.key(0)!)!);
    expect(saved.practice_done).toBe(true);
    expect(Object.keys(saved.answers.clips)).toHaveLength(1);
  });

  test("practice time does not count towards duration_s", async () => {
    const { study } = await kitStudy(G, (c) => { withPractice(c, two); c.parts.clips.extend = false; c.parts.clips.session_size = 3; });
    let t = 0;
    const c = await mount(study, { now: () => t * 1000 });
    const done = new Promise<CompleteEvent>((r) => c.on("complete", r));
    btn("start")!.click();
    t = 500; answer(); btn("next")!.click();
    t = 1000; answer(); btn("next")!.click();
    t = 1010; answer(); btn("next")!.click();
    t = 1020; answer(); btn("next")!.click();
    t = 1030; answer(); btn("next")!.click();
    t = 1040;
    btn("finish")!.click();
    expect((await done).submission.delivery.duration_s).toBe(40);
  });

  test("a study without practice has no practice flag and no practice screen", async () => {
    const { study } = await kitStudy(G);
    const c = await mount(study);
    btn("start")!.click();
    expect($("h2").textContent).toBe("Clip 1 of 3");
    expect("practice_done" in c.getState()).toBe(false);
  });
});

describe("the open-data sentence needs no key", () => {
  const SENTENCE = "Your answers may be published as open data.";
  test("parts.clips.intro is shown on the first screen, before any rated clip (practice included)", async () => {
    const { study } = await kitStudy(G, (c) => { withPractice(c, two); c.parts.clips.intro = ["Now the clips.", SENTENCE]; });
    const c = await mount(study);
    expect(c.getState().kind).toBe("intro");
    expect($(".bp").textContent).toContain(SENTENCE);
    btn("start")!.click();
    expect(c.getState().kind).toBe("practice");
  });
  test("privacy text sits beside the opt-in on the results page", async () => {
    const { study, reveal } = await kitStudy(G, (c) => (c.privacy = `Opting in sends your ratings. ${SENTENCE}`));
    const o = await participantOrder(study, SESSIONS[0]);
    const clips = Object.fromEntries(o.blocks[0].clips.map((x) => [x, { drawn: 3, same: 3 }]));
    const submission = buildSubmission(study, { session: SESSIONS[0], order: o, blocks: 1, answers: { baseline: {}, clips }, delivery: { autoplay: true, keyboard: false, seconds: 30 } });
    const el = document.createElement("div");
    document.body.append(el);
    track(mountResults(el, { study, reveal, submission, onSubmit: async () => ({ ok: true, status: 200 }) }));
    const optin = el.querySelector(".bp-optin")!;
    expect(optin.textContent).toContain(SENTENCE);
    expect(optin.querySelector('[data-bp="submit"]')).toBeTruthy();
  });
});
