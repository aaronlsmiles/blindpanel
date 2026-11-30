// @vitest-environment jsdom
import { afterEach, describe, expect, test } from "vitest";
import { spearman } from "../src/stats/basic.js";
import { landing } from "../src/stats/landing.js";
import type { Reveal, Study, Submission } from "../src/core/types.js";
import { mountResults } from "../src/ui/results.js";
import { cleanup, track } from "./ui-helpers.js";

afterEach(cleanup);

const N = 9;
const codes = Array.from({ length: N }, (_, i) => `c${i}`);
const raterScores = [1, 2, 3, 4, 5, 2, 4, 3, 5];
const mine = [2, 2, 4, 4, 5, 1, 5, 3, 4];

function fixture(over: { raters?: (number | null)[][]; names?: string[] } = {}) {
  const rows = over.raters ?? [raterScores];
  const study = {
    blindpanel: 1, id: "one", instrument: "1", text_sha256: "", seed: "s", title: "t",
    scales: { s: { kind: "ordinal", min: 1, max: 5, labels: ["a", "b", "c", "d", "e"] } },
    questions: [{ id: "q", part: "clips", text: "Q?", notes: [], intro_notes: [], scale: "s" }],
    panels: [{ code: "p0", image: "p0.png" }],
    parts: {
      baseline: null,
      clips: {
        intro: [], watch_note: "w", clip_seconds: 1, session_size: N, extend: false,
        video: { loop: true, muted: true, autoplay: "never" },
        items: codes.map((code) => ({ code, video: `${code}.mp4`, reference: "p0" })),
      },
    },
    modes: { public: { submit: false, tally: false, min_crowd_n: 5 } },
    endpoints: { submit: "", tally: "", reveal: "" },
    privacy: "Privacy.",
  } as unknown as Study;
  const reveal: Reveal = {
    study: "one",
    items: Object.fromEntries(codes.map((c, i) => [c, { label: `Model ${i}`, meta: {} }])),
    reference: { raters: over.names ?? rows.map((_, i) => `R${i + 1}`), ratings: { q: rows }, metrics: [] },
  };
  const submission = {
    format: "blindpanel/1", study: "one", instrument: "1", session: "x",
    order: { baseline: [], clips: codes },
    answers: { baseline: {}, clips: Object.fromEntries(codes.map((c, i) => [c, { q: mine[i] }])) },
    delivery: { autoplay: false, keyboard: false, duration_s: 100, ui: "t" },
  } as Submission;
  return { study, reveal, submission };
}

describe("landing() with one reference rater", () => {
  test("rho is you against that rater, directly", () => {
    const l = landing({ you: mine, panel: [raterScores], raters: ["A"] });
    expect(l.rho_you).toBeCloseTo(spearman(mine, raterScores)!, 12);
    expect(l.single_reference).toBe(true);
    expect(l.n).toBe(9);
    expect(l.alpha_panel).toBeNull();
    expect(l.rater_rhos).toEqual([]);
    expect(l.bias).toBeCloseTo(mine.reduce((a, v, i) => a + v - raterScores[i], 0) / 9, 12);
  });
  test("a constant answer set gives no rho; fewer than three shared answers gives none", () => {
    expect(landing({ you: Array(9).fill(3), panel: [raterScores], raters: ["A"] }).rho_you).toBeNull();
    expect(landing({ you: [1, 2, null, null, null, null, null, null, null], panel: [raterScores], raters: ["A"] }).rho_you).toBeNull();
  });
  test("leaving the author out of a two-rater panel makes it a single-reference one", () => {
    const l = landing({ you: mine, panel: [raterScores, [5, 4, 3, 2, 1, 1, 2, 3, 4]], raters: ["A", "B"], exclude: "B" });
    expect(l.single_reference).toBe(true);
    expect(l.rho_you).toBeCloseTo(spearman(mine, raterScores)!, 12);
  });
  test("a panel of two or more is unchanged", () => {
    const l = landing({ you: mine, panel: [raterScores, [5, 4, 3, 2, 1, 1, 2, 3, 4]], raters: ["A", "B"] });
    expect(l.single_reference).toBeUndefined();
    expect(l.rater_rhos).toHaveLength(2);
  });
});

describe("results page with one reference rater", () => {
  test("names the reference rater, shows rho and no panel table, alpha or 'each against the others'", () => {
    const { study, reveal, submission } = fixture();
    const el = document.createElement("div");
    document.body.append(el);
    const c = track(mountResults(el, { study, reveal, submission }));
    const t = document.body.textContent ?? "";
    expect(t).not.toContain("Too few answers");
    expect(el.querySelector('[data-bp="headline"]')!.textContent).toContain("the reference rater");
    expect(el.querySelector('[data-bp="headline"]')!.textContent).toContain(`is ${spearman(mine, raterScores)!.toFixed(2)}`);
    expect(c.getState().landings.q.single_reference).toBe(true);
    expect(el.querySelector("table.bp-table caption")?.textContent ?? "").not.toContain("each rater against the others");
    expect(t).not.toContain("each rater against the others");
    expect(t).not.toContain("Krippendorff");
    expect(t).not.toMatch(/Panel agreement on these clips/);
    expect(t).not.toContain("with you added");
    expect(t).toMatch(/more lenient|stricter|right at the reference rater/);
    expect(t).toContain("the reference rater's");
  });
  test("a panel of two still gets its table and the panel wording", () => {
    const { study, reveal, submission } = fixture({ raters: [raterScores, [5, 4, 3, 2, 1, 1, 2, 3, 4]] });
    const el = document.createElement("div");
    document.body.append(el);
    track(mountResults(el, { study, reveal, submission }));
    expect(el.textContent).toContain("each rater against the others");
    expect(el.textContent).not.toContain("the reference rater");
  });
});

describe("single-reference copy", () => {
  const mountOne = (o: Parameters<typeof fixture>[0], tally = false) => {
    const f = fixture(o);
    if (tally) { f.study.modes.public.tally = true; f.study.modes.public.submit = false; }
    const el = document.createElement("div");
    document.body.append(el);
    track(mountResults(el, { ...f, ...(tally ? { loadTally: async () => ({ n_sessions: 3, items: Object.fromEntries(codes.map((c) => [c, { q: { n: 3, counts: [0, 1, 1, 1, 0] } }])) }) as any } : {}) }));
    return el;
  };
  test("the count is the clips both of you rated, not the clips you rated", () => {
    const withGaps = [...raterScores].map((v, i) => (i === 2 || i === 6 ? null : v));
    const t = mountOne({ raters: [withGaps] }).querySelector('[data-bp="headline"]')!.textContent;
    expect(t).toContain("over 7 clips");
  });
  test("the heading says the reference rater, not the panel; a two-rater panel keeps 'About this panel'", () => {
    const f = fixture({});
    f.reveal.reference!.caveats = ["A caveat."];
    const el = document.createElement("div");
    document.body.append(el);
    track(mountResults(el, f));
    expect(el.textContent).toContain("About the reference rater");
    expect(el.textContent).not.toContain("About this panel");
    const g = fixture({ raters: [raterScores, [5, 4, 3, 2, 1, 1, 2, 3, 4]] });
    g.reveal.reference!.caveats = ["A caveat."];
    const el2 = document.createElement("div");
    document.body.append(el2);
    track(mountResults(el2, g));
    expect(el2.textContent).toContain("About this panel");
  });
  test("the crowd line names the reference rater when there is one", async () => {
    const el = mountOne({}, true);
    await new Promise((r) => setTimeout(r, 10));
    expect(el.textContent).toContain("agrees with the reference rater's at ρ");
    expect(el.textContent).not.toContain("agrees with the panel's");
  });
});
