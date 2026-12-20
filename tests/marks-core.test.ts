import { beforeAll, describe, expect, test } from "vitest";
import { instrumentText, textHash } from "../src/core/lock.js";
import { participantOrder } from "../src/core/order.js";
import { buildSubmission, UI_VERSION, validateSubmission } from "../src/core/payload.js";
import { sha256Hex } from "../src/core/rng.js";
import type { Study, Submission } from "../src/core/types.js";
import { flagsFor } from "../src/server/flags.js";
import { createSubmitHandler } from "../src/server/handlers.js";
import { memoryStore } from "../src/server/stores/memory.js";
import { tallyRows } from "../src/server/stores/tally.js";
import { loadExample, SESSION } from "./helpers.js";
import { issues, kitConfig, kitStudy } from "./kit-helpers.js";

const MARKS = [
  { id: "snap-slight", label: "Snap at start or end: slight" },
  { id: "snap-big", label: "Snap at start or end: big" },
  { id: "standout", label: "Standout" },
  { id: "poor", label: "Poor" },
];
const withMarks = (c: any) => (c.parts.clips.marks = structuredClone(MARKS));
const NO_GROUPS = [undefined, undefined, undefined];

describe("marks: schema", () => {
  test("parses, with and without a heading", () => {
    expect(issues(kitConfig(NO_GROUPS, withMarks))).toEqual([]);
    expect(issues(kitConfig(NO_GROUPS, (c) => { withMarks(c); c.parts.clips.marks_heading = "Tick if it applies"; }))).toEqual([]);
  });
  test("one to six marks", () => {
    expect(issues(kitConfig(NO_GROUPS, (c) => (c.parts.clips.marks = MARKS.slice(0, 1))))).toEqual([]);
    const six = Array.from({ length: 6 }, (_, i) => ({ id: `m${i}`, label: `Mark ${i}` }));
    expect(issues(kitConfig(NO_GROUPS, (c) => (c.parts.clips.marks = six)))).toEqual([]);
    expect(issues(kitConfig(NO_GROUPS, (c) => (c.parts.clips.marks = [...six, { id: "m6", label: "Mark 6" }])))).toContainEqual({
      path: "parts.clips.marks",
      message: expect.stringMatching(/<=6 items/),
    });
    expect(issues(kitConfig(NO_GROUPS, (c) => (c.parts.clips.marks = [])))).toContainEqual({
      path: "parts.clips.marks",
      message: expect.stringMatching(/>=1 items/),
    });
  });
  test.each([
    ["a duplicate mark id", (c: any) => (c.parts.clips.marks[1].id = "snap-slight"), "parts.clips.marks", /duplicate mark id snap-slight/],
    ["a mark id that is a question id", (c: any) => (c.parts.clips.marks[2].id = "drawn"), "parts.clips.marks.2.id", /mark id drawn is also a question id/],
    ["a bad mark id", (c: any) => (c.parts.clips.marks[0].id = "no spaces"), "parts.clips.marks.0.id", /letters, digits/],
    ["an empty label", (c: any) => (c.parts.clips.marks[0].label = ""), "parts.clips.marks.0.label", /./],
    ["a 201-character label", (c: any) => (c.parts.clips.marks[0].label = "x".repeat(201)), "parts.clips.marks.0.label", /./],
    ["HTML in a label", (c: any) => (c.parts.clips.marks[0].label = "<b>x</b>"), "parts.clips.marks.0.label", /\*\*bold\*\* only/],
    ["an unknown key on a mark", (c: any) => (c.parts.clips.marks[0].weight = 2), "parts.clips.marks.0", /./],
    ["a heading without marks", (c: any) => { delete c.parts.clips.marks; c.parts.clips.marks_heading = "x"; }, "parts.clips.marks_heading", /needs parts.clips.marks/],
    ["an empty heading", (c: any) => (c.parts.clips.marks_heading = ""), "parts.clips.marks_heading", /./],
  ])("refuses %s, at its path", (_n, edit, path, message) => {
    expect(issues(kitConfig(NO_GROUPS, (c) => { withMarks(c); edit(c); }))).toContainEqual({ path, message: expect.stringMatching(message) });
  });
  test("a mark id that is a baseline question id is refused too", async () => {
    await expect(loadExample("synthetic", (c) => (c.parts.clips.marks = [{ id: "drawing", label: "x" }]))).rejects.toThrow(/mark id drawing is also a question id/);
  });
  test("a mark id of 128 characters is allowed, as for a question", () => {
    expect(issues(kitConfig(NO_GROUPS, (c) => { withMarks(c); c.parts.clips.marks[0].id = "a".repeat(128); }))).toEqual([]);
  });
});

describe("marks: compile", () => {
  test("study.json carries the marks and the default heading", async () => {
    const { study } = await kitStudy(NO_GROUPS, withMarks);
    expect(study.parts.clips.marks).toEqual(MARKS);
    expect(study.parts.clips.marks_heading).toBe("Marks, not scored");
  });
  test("a configured heading is carried", async () => {
    const { study } = await kitStudy(NO_GROUPS, (c) => { withMarks(c); c.parts.clips.marks_heading = "Tick if it applies"; });
    expect(study.parts.clips.marks_heading).toBe("Tick if it applies");
  });
  test("a study without marks carries neither key, and serialises exactly as before", async () => {
    const { study } = await kitStudy(NO_GROUPS);
    expect(study.parts.clips).not.toHaveProperty("marks");
    expect(study.parts.clips).not.toHaveProperty("marks_heading");
    expect(await sha256Hex(JSON.stringify(study))).toBe("b6c8b89a8df721e505d6b32173ff2cf3b5b4b3e0275f61b6463e7ce5ba6e3304");
    const syn = (await loadExample("synthetic")).study;
    expect(await sha256Hex(JSON.stringify(syn))).toBe("bdbe0c3e91ce1fe0cc957eb0e25401a9b442efa04825daa1b58b0ed9557bdd51");
  });
  test("the default privacy line says marks are sent when a study offers them", async () => {
    const { study } = await kitStudy(NO_GROUPS, withMarks);
    expect(study.privacy).toBe(
      "No names, accounts, cookies, IP addresses or browser details are stored. Opting in sends a random session id, your answers, any marks you ticked, their order and a rounded duration.",
    );
  });
  test("a study without marks keeps the default privacy line word for word", async () => {
    const { study } = await kitStudy(NO_GROUPS);
    expect(study.privacy).toBe(
      "No names, accounts, cookies, IP addresses or browser details are stored. Opting in sends a random session id, your answers, their order and a rounded duration.",
    );
  });
  test("an author's own privacy line is kept, marks or not", async () => {
    const { study } = await kitStudy(NO_GROUPS, (c) => { withMarks(c); c.privacy = "Our own words."; });
    expect(study.privacy).toBe("Our own words.");
  });
  test("the marks are never in reveal.json", async () => {
    const c = await kitStudy(NO_GROUPS, withMarks);
    expect(JSON.stringify(c.reveal)).not.toMatch(/Standout/);
  });
});

describe("marks: lock", () => {
  const hash = async (edit?: (c: any) => void) => (await kitStudy(NO_GROUPS, edit)).lock.text_sha256;
  test("a study without marks keeps the hash it had before marks existed", async () => {
    expect(await hash()).toBe("e092d2a3e895f3937ba30d0a84ebd1faf590eb8dfddb31ee3879d63eecf05104");
  });
  test("marks change the hash; so do a label, the order and the heading", async () => {
    const base = await hash();
    const a = await hash(withMarks);
    expect(a).not.toBe(base);
    expect(await hash((c) => { withMarks(c); c.parts.clips.marks[3].label = "Poor!"; })).not.toBe(a);
    expect(await hash((c) => { withMarks(c); c.parts.clips.marks.reverse(); })).not.toBe(a);
    expect(await hash((c) => { withMarks(c); c.parts.clips.marks_heading = "Tick if it applies"; })).not.toBe(a);
  });
  test("an explicit default heading hashes like the implied one", async () => {
    expect(await hash((c) => { withMarks(c); c.parts.clips.marks_heading = "Marks, not scored"; })).toBe(await hash(withMarks));
  });
  test("instrumentText has no marks key for a markless study", async () => {
    const { study } = await kitStudy(NO_GROUPS);
    expect(Object.keys(instrumentText(study))).not.toContain("marks");
    expect(await textHash(instrumentText(study))).toBe("e092d2a3e895f3937ba30d0a84ebd1faf590eb8dfddb31ee3879d63eecf05104");
  });
});

describe("marks: submissions", () => {
  let study: Study;
  let plain: Study;
  beforeAll(async () => {
    ({ study } = await loadExample("synthetic", (c) => (c.parts.clips.marks = structuredClone(MARKS))));
    ({ study: plain } = await loadExample("synthetic"));
  });

  async function make(s: Study, marks?: Record<string, string[]>): Promise<Submission> {
    const order = await participantOrder(s, SESSION);
    const answers = { baseline: {} as Record<string, Record<string, number>>, clips: {} as Record<string, Record<string, number>> };
    order.blocks[0].baseline.forEach((p, i) => (answers.baseline[p] = { drawing: (i % 5) + 1 }));
    order.blocks[0].clips.forEach((c, i) => (answers.clips[c] = { look: (i % 5) + 1, same: ((i + 1) % 5) + 1 }));
    return buildSubmission(s, { session: SESSION, order, blocks: 1, answers, marks, delivery: { autoplay: true, keyboard: false, seconds: 63 } });
  }

  test("buildSubmission carries marks only when some are ticked", async () => {
    const [c1, c2] = (await participantOrder(study, SESSION)).blocks[0].clips;
    const s = await make(study, { [c1]: ["standout"], [c2]: [] });
    expect(s.marks).toEqual({ clips: { [c1]: ["standout"] } });
    expect(await make(study, { [c1]: [], [c2]: [] })).not.toHaveProperty("marks");
    expect(await make(study, {})).not.toHaveProperty("marks");
    expect(await make(study)).not.toHaveProperty("marks");
  });

  test("valid marks pass and come through unchanged", async () => {
    const [c1, c2] = (await participantOrder(study, SESSION)).blocks[0].clips;
    const s = JSON.parse(JSON.stringify(await make(study, { [c1]: ["snap-slight", "standout"], [c2]: ["poor"] })));
    const r = await validateSubmission(study, s);
    expect(r.ok && r.value.marks).toEqual({ clips: { [c1]: ["snap-slight", "standout"], [c2]: ["poor"] } });
  });

  test("empty lists are dropped; a body that is all empty lists has no marks at all", async () => {
    const [c1, c2] = (await participantOrder(study, SESSION)).blocks[0].clips;
    const s: any = await make(study);
    s.marks = { clips: { [c1]: [], [c2]: ["poor"] } };
    const a = await validateSubmission(study, s);
    expect(a.ok && a.value.marks).toEqual({ clips: { [c2]: ["poor"] } });
    s.marks = { clips: { [c1]: [], [c2]: [] } };
    const b = await validateSubmission(study, s);
    expect(b.ok && b.value).not.toHaveProperty("marks");
    s.marks = { clips: {} };
    const c = await validateSubmission(study, s);
    expect(c.ok && c.value).not.toHaveProperty("marks");
  });

  test("a submission with no marks is accepted by a study with marks", async () => {
    const r = await validateSubmission(study, JSON.parse(JSON.stringify(await make(study))));
    expect(r.ok && r.value).not.toHaveProperty("marks");
  });

  test.each([
    ["a clip code not in the order", (s: any) => (s.marks = { clips: { cxxxxx: ["poor"] } })],
    ["an undeclared id", (s: any) => (s.marks = { clips: { [s.order.clips[0]]: ["great"] } })],
    ["a question id used as a mark", (s: any) => (s.marks = { clips: { [s.order.clips[0]]: ["look"] } })],
    ["a duplicate in one list", (s: any) => (s.marks = { clips: { [s.order.clips[0]]: ["poor", "poor"] } })],
    ["a non-array list", (s: any) => (s.marks = { clips: { [s.order.clips[0]]: "poor" } })],
    ["a non-string id", (s: any) => (s.marks = { clips: { [s.order.clips[0]]: [1] } })],
    ["marks that are not an object", (s: any) => (s.marks = ["poor"])],
    ["null marks", (s: any) => (s.marks = null)],
    ["marks without clips", (s: any) => (s.marks = {})],
    ["clips that are not an object", (s: any) => (s.marks = { clips: [] })],
    ["a stray key beside clips", (s: any) => (s.marks = { clips: {}, baseline: {} })],
  ])("refuses %s", async (_n, edit) => {
    const s: any = JSON.parse(JSON.stringify(await make(study)));
    edit(s);
    const r = await validateSubmission(study, s);
    expect(r).toMatchObject({ ok: false, status: 400 });
  });

  test("a clip from an unfinished block is refused", async () => {
    const order = await participantOrder(study, SESSION);
    const later = order.blocks[1].clips[0];
    const s: any = JSON.parse(JSON.stringify(await make(study)));
    s.marks = { clips: { [later]: ["poor"] } };
    expect(await validateSubmission(study, s)).toMatchObject({ ok: false });
  });

  test("a study without marks refuses a submission carrying marks, even an empty one", async () => {
    const s: any = JSON.parse(JSON.stringify(await make(plain)));
    for (const marks of [{ clips: { [s.order.clips[0]]: ["poor"] } }, { clips: {} }, null, {}]) {
      s.marks = marks;
      const r = await validateSubmission(plain, s);
      expect(r).toMatchObject({ ok: false, status: 400 });
    }
  });

  test("a markless submission to a markless study serialises exactly as before", async () => {
    const s = await make(plain);
    const order = await participantOrder(plain, SESSION);
    expect(UI_VERSION).toMatch(/^blindpanel@/);
    expect(JSON.stringify(s)).toBe(
      `{"format":"blindpanel/1","study":"synthetic","instrument":"1","session":"${SESSION}","order":{"baseline":${JSON.stringify(order.blocks[0].baseline)},"clips":${JSON.stringify(order.blocks[0].clips)}},` +
        `"answers":{"baseline":{"pw8bmg":{"drawing":1}},"clips":{"c580jm":{"look":1,"same":2},"cjjptg":{"look":2,"same":3}}},"delivery":{"autoplay":true,"keyboard":false,"duration_s":60,"ui":"${UI_VERSION}"}}`,
    );
    const r = await validateSubmission(plain, JSON.parse(JSON.stringify(s)));
    expect(r.ok && JSON.stringify(r.value)).toBe(JSON.stringify(s));
  });
});

describe("marks: server rows, flags and tally", () => {
  let study: Study;
  beforeAll(async () => ({ study } = await loadExample("synthetic", (c) => (c.parts.clips.marks = structuredClone(MARKS)))));

  const post = (store: ReturnType<typeof memoryStore>, body: unknown, s: Study = study) =>
    createSubmitHandler({ study: s, store, allowedOrigins: ["https://x.org"], day: () => "2026-12-19" })(
      new Request("https://x.org/api/submit", { method: "POST", headers: { "content-type": "application/json", origin: "https://x.org" }, body: JSON.stringify(body) }),
    );
  async function body(withMarks: boolean) {
    const order = await participantOrder(study, SESSION);
    const [c1, c2] = order.blocks[0].clips;
    const answers = {
      baseline: Object.fromEntries(order.blocks[0].baseline.map((p) => [p, { drawing: 3 }])),
      clips: { [c1]: { look: 1, same: 2 }, [c2]: { look: 2, same: 3 } },
    };
    return buildSubmission(study, { session: SESSION, order, blocks: 1, answers, marks: withMarks ? { [c1]: ["standout", "poor"] } : undefined, delivery: { autoplay: true, keyboard: false, seconds: 63 } });
  }

  test("the stored row has marks when ticked and no marks key otherwise", async () => {
    const withStore = memoryStore();
    expect((await post(withStore, await body(true))).status).toBe(200);
    const [r] = await withStore.rows(study.id);
    expect(Object.keys(r.marks!.clips)).toHaveLength(1);
    expect(Object.values(r.marks!.clips)[0]).toEqual(["standout", "poor"]);

    const without = memoryStore();
    expect((await post(without, await body(false))).status).toBe(200);
    expect(Object.keys((await without.rows(study.id))[0])).not.toContain("marks");
  });

  test("a row serialises exactly as it did before marks when none are ticked", async () => {
    const store = memoryStore();
    await post(store, await body(false));
    const o = await participantOrder(study, SESSION);
    const [c1, c2] = o.blocks[0].clips;
    expect(JSON.stringify(await store.rows(study.id))).toBe(
      `[{"study":"synthetic","instrument":"1","session":"${SESSION}","order":{"baseline":${JSON.stringify(o.blocks[0].baseline)},"clips":["${c1}","${c2}"]},` +
        `"answers":{"baseline":{"${o.blocks[0].baseline[0]}":{"drawing":3}},"clips":{"${c1}":{"look":1,"same":2},"${c2}":{"look":2,"same":3}}},` +
        `"delivery":{"autoplay":true,"keyboard":false,"duration_s":60,"ui":"${UI_VERSION}"},"flags":[],"received_day":"2026-12-19"}]`,
    );
  });

  test("marks never change the flags or the tally", async () => {
    const a = await body(true);
    const b = await body(false);
    expect(flagsFor(study, a)).toEqual(flagsFor(study, b));
    // a straight line with marks is still a straight line, and a varied one is still clean
    const clips = Object.fromEntries(a.order.clips.map((c) => [c, { look: 3, same: 3 }]));
    expect(flagsFor(study, { ...a, answers: { ...a.answers, clips }, marks: { clips: { [a.order.clips[0]]: ["poor"] } } })).toEqual(["straightline"]);
    const store = memoryStore();
    const store2 = memoryStore();
    await post(store, a);
    await post(store2, b);
    expect(await store.tally(study.id, 1)).toEqual(await store2.tally(study.id, 1));
    const rows = await store.rows(study.id);
    expect(tallyRows(study.id, rows, 1)).toEqual(tallyRows(study.id, rows.map(({ marks: _m, ...r }) => r), 1));
  });
});
