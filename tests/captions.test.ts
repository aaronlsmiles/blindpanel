// @vitest-environment jsdom
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, test } from "vitest";
import { parse, stringify } from "yaml";
import { loadStudy } from "../src/cli/load.js";
import { main } from "../src/cli/main.js";
import { buildSite } from "../src/cli/site.js";
import { verify } from "../src/cli/verify.js";
import { instrumentText, textHash } from "../src/core/lock.js";
import { mountSession } from "../src/ui/session.js";
import { issues, kitConfig, kitStudy, SESSIONS } from "./kit-helpers.js";
import { cleanup, stubMedia, track } from "./ui-helpers.js";

afterEach(cleanup);
beforeEach(stubMedia);
const EX = join(import.meta.dirname, "../examples/synthetic");
const tmp = mkdtempSync(join(tmpdir(), "bp-captions-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const GROUPS = ["north", "north", "south"];
const withCaptions = (c: any) => (c.parts.clips.captions = { north: "A **wide** shot, slow.", south: "A close shot." });

describe("captions: schema", () => {
  test("parses; a group without grouped is allowed when captions use it", () => {
    expect(issues(kitConfig(GROUPS, withCaptions))).toEqual([]);
  });
  test.each([
    ["a group with no caption", (c: any) => delete c.parts.clips.captions.south, "parts.clips.captions", /group south has no caption/],
    ["a caption for a group no clip uses", (c: any) => (c.parts.clips.captions.west = "x"), "parts.clips.captions.west", /no clip is in group west/],
    ["HTML in a caption", (c: any) => (c.parts.clips.captions.south = "<b>x</b>"), "parts.clips.captions.south", /\*\*bold\*\* only/],
    ["an empty caption", (c: any) => (c.parts.clips.captions.south = ""), "parts.clips.captions.south", /./],
  ])("refuses %s, at its path", (_n, edit, path, message) => {
    expect(issues(kitConfig(GROUPS, (c) => { withCaptions(c); edit(c); }))).toContainEqual({ path, message: expect.stringMatching(message) });
  });
  test("captions on a study whose clips have no group refuse every caption", () => {
    const got = issues(kitConfig([undefined, undefined], (c) => (c.parts.clips.captions = { north: "x" })));
    expect(got).toContainEqual({ path: "parts.clips.captions.north", message: expect.stringMatching(/no clip is in group north/) });
  });
});

describe("captions: compile and lock", () => {
  test("captions change the hash, a changed caption changes it again, and key order does not matter", async () => {
    const hash = async (captions: Record<string, string>) =>
      (await kitStudy(GROUPS, (c) => (c.parts.clips.captions = captions))).lock.text_sha256;
    const a = await hash({ north: "One.", south: "Two." });
    expect(await hash({ south: "Two.", north: "One." })).toBe(a);
    expect(await hash({ north: "One!", south: "Two." })).not.toBe(a);
    const none = await kitStudy(Array(3).fill(undefined));
    expect(none.lock.text_sha256).not.toBe(a);
    expect("captions" in none.study.parts.clips).toBe(false);
    expect(JSON.stringify(instrumentText(none.study))).not.toContain("captions");
    const { study } = await kitStudy(GROUPS, withCaptions);
    expect(study.parts.clips.captions).toEqual({ north: "A **wide** shot, slow.", south: "A close shot." });
    expect(await textHash(instrumentText(study))).toBe(await hash({ north: "A **wide** shot, slow.", south: "A close shot." }));
  });
});

describe("captions: the page", () => {
  test("each clip screen shows its group's caption, formatted like other wording", async () => {
    const { study } = await kitStudy(GROUPS, (c) => { withCaptions(c); c.parts.clips.extend = false; c.parts.clips.session_size = 3; });
    const el = document.createElement("div");
    document.body.append(el);
    const c = track(mountSession(el, study, { session: SESSIONS[0], storage: null, reducedMotion: false }));
    await c.ready;
    el.querySelector<HTMLButtonElement>('[data-bp="start"]')!.click();
    const group = new Map(study.parts.clips.items.map((i) => [i.code, i.group]));
    const order = (await import("../src/core/order.js")).participantOrder;
    const o = await order(study, SESSIONS[0]);
    for (const code of o.clips) {
      const cap = el.querySelector(".bp-caption")!;
      expect(cap.textContent).toBe(group.get(code) === "north" ? "A wide shot, slow." : "A close shot.");
      if (group.get(code) === "north") expect(cap.querySelector("strong")?.textContent).toBe("wide");
      for (const fs of el.querySelectorAll("fieldset.bp-q")) fs.querySelector<HTMLInputElement>('input[value="4"]')!.click();
      el.querySelector<HTMLButtonElement>('[data-bp="next"]')!.click();
    }
  });
  test("without captions there is no caption element", async () => {
    const { study } = await kitStudy(Array(3).fill(undefined));
    const el = document.createElement("div");
    document.body.append(el);
    const c = track(mountSession(el, study, { session: SESSIONS[0], storage: null, reducedMotion: false }));
    await c.ready;
    el.querySelector<HTMLButtonElement>('[data-bp="start"]')!.click();
    expect(el.querySelector(".bp-caption")).toBeNull();
  });
});

describe("captions: verify and lock", () => {
  async function copy() {
    const dir = mkdtempSync(join(tmp, "s-"));
    cpSync(EX, dir, { recursive: true });
    const y = join(dir, "study.yaml");
    const c = parse(readFileSync(y, "utf8"));
    const g: Record<string, string> = { "box-still_engine-alpha": "box", "box-drift_engine-beta": "box", "grid-blur_engine-gamma": "grid" };
    for (const x of c.items.clips) x.group = g[x.id];
    c.parts.clips.captions = { box: "A box.", grid: "A grid." };
    c.instrument = "2";
    writeFileSync(y, stringify(c));
    return { dir, y, edit: (f: (c: any) => void) => { const d = parse(readFileSync(y, "utf8")); f(d); writeFileSync(y, stringify(d)); } };
  }
  const failed = async (y: string, dist?: string) => (await verify(await loadStudy(y), { dist })).filter((c) => !c.ok).map((c) => c.name);

  test("locked, it verifies; a changed caption fails verify, and lock refuses until the instrument is bumped", async () => {
    const { y, edit } = await copy();
    expect(await main(["lock", y])).toBe(0);
    expect(await failed(y)).toEqual([]);
    edit((c) => (c.parts.clips.captions.box = "A box, seen from above."));
    expect(await failed(y)).toEqual(["wording matches study.lock.json"]);
    expect(await main(["lock", y]).catch((e) => e.message)).toMatch(/Bump instrument/);
    edit((c) => (c.instrument = "3"));
    expect(await main(["lock", y])).toBe(0);
    expect(await failed(y)).toEqual([]);
  });
  test("a banned word in a caption fails the study.json scan, and the built site's scan too", async () => {
    const { dir, y, edit } = await copy();
    edit((c) => (c.parts.clips.captions.grid = "Made by engine-beta."));
    await main(["lock", y]);
    const l = await loadStudy(y);
    expect(await failed(y)).toContain("no banned term in study.json");
    expect((await verify(l, { dist: buildSite(l, join(dir, "site")) })).filter((c) => !c.ok).map((c) => c.name)).toContain("no banned term in the built site (reveal.json exempt)");
  });
});
