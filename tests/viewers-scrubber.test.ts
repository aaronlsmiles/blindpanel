// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { defineViewers } from "../src/viewers/index.js";
import type { BpClipCompare } from "../src/viewers/clip-compare.js";
import type { BpScrubber } from "../src/viewers/scrubber.js";
import { timeFor } from "../src/viewers/clock.js";
import { fakeMedia, resetViewers, settle, stubFetch, take } from "./viewers-helpers.js";

let media: ReturnType<typeof fakeMedia>;
beforeAll(defineViewers);
beforeEach(() => { media = fakeMedia(); });
afterEach(resetViewers);

async function mount(scrub = "", files: Record<string, unknown> = { "/takes/a.json": take() }) {
  stubFetch(files);
  document.body.innerHTML = `<bp-clip-compare id="c" src="/takes/a.json"></bp-clip-compare><bp-scrubber for="c" ${scrub}></bp-scrubber>`;
  await settle();
  const clip = document.querySelector<BpClipCompare>("bp-clip-compare")!;
  media.ready(clip.querySelector("video")!);
  const scrubber = document.querySelector<BpScrubber>("bp-scrubber")!;
  const slider = () => scrubber.querySelector<HTMLElement>('[role="slider"]')!;
  const press = (key: string, init: KeyboardEventInit = {}) => slider().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }));
  const seeks: number[] = [];
  clip.addEventListener("bp-seek", (e) => seeks.push((e as CustomEvent).detail.t));
  return { clip, scrubber, slider, press, seeks };
}

describe("<bp-scrubber>", () => {
  test("draws the curve with a baseline and a playhead, and is a slider over the clip's frames", async () => {
    const { scrubber, slider } = await mount();
    const s = slider();
    expect(s.getAttribute("aria-valuemin")).toBe("0");
    expect(s.getAttribute("aria-valuemax")).toBe("120");
    expect(s.getAttribute("aria-valuenow")).toBe("0");
    expect(s.getAttribute("aria-valuetext")).toBe("frame 0 of 121, 0.00 s, mid-grey 0.20");
    expect(s.tabIndex).toBe(0);
    expect(scrubber.querySelector(".bpv-base")).not.toBeNull();
    expect(scrubber.querySelector(".bpv-playhead")).not.toBeNull();
    expect(scrubber.querySelector(".bpv-curve-line")!.getAttribute("d")).toMatch(/^M.*L.*L.*L/);
    expect(s.querySelector("svg")!.getAttribute("aria-hidden")).toBe("true");
  });

  test("follows the clip's bp-timeupdate, by events alone", async () => {
    const { clip, slider, scrubber } = await mount();
    const x0 = scrubber.querySelector(".bpv-playhead")!.getAttribute("x1");
    clip.seekFrame(12);
    expect(slider().getAttribute("aria-valuenow")).toBe("12");
    expect(slider().getAttribute("aria-valuetext")).toBe("frame 12 of 121, 0.50 s, mid-grey 0.10");
    expect(scrubber.querySelector(".bpv-playhead")!.getAttribute("x1")).not.toBe(x0);
  });

  test("another element's timeupdate does not move it", async () => {
    const { slider } = await mount();
    document.body.insertAdjacentHTML("beforeend", '<div id="other"></div>');
    document.getElementById("other")!.dispatchEvent(new CustomEvent("bp-timeupdate", { bubbles: true, detail: { t: 1, frame: 24 } }));
    expect(slider().getAttribute("aria-valuenow")).toBe("0");
  });

  test("arrow keys move one sample, Shift one frame, Home and End the ends", async () => {
    const { clip, press, seeks, slider } = await mount();
    press("ArrowRight");
    expect(seeks.at(-1)).toBeCloseTo(0.25, 12); // frame 6, the next sample
    expect(clip.frame).toBe(6);
    press("ArrowRight", { shiftKey: true });
    expect(clip.frame).toBe(7);
    press("ArrowRight");
    expect(clip.frame).toBe(12);
    press("ArrowLeft", { shiftKey: true });
    expect(clip.frame).toBe(11);
    press("ArrowLeft");
    expect(clip.frame).toBe(6); // previous sample from 11
    press("End");
    expect(clip.frame).toBe(120);
    press("ArrowRight");
    expect(clip.frame).toBe(120); // past the last sample: stays
    press("Home");
    expect(clip.frame).toBe(0);
    expect(slider().getAttribute("aria-valuenow")).toBe("0");
    const n = seeks.length;
    press("a");
    expect(seeks).toHaveLength(n);
  });

  test("clicking and dragging asks the clip to seek to the time under the pointer", async () => {
    const { clip, scrubber, seeks } = await mount();
    const box = scrubber.querySelector("svg")!;
    box.getBoundingClientRect = () => ({ left: 100, width: 640, top: 0, height: 128, right: 740, bottom: 128, x: 100, y: 0, toJSON() {} });
    const curve = scrubber.querySelector(".bpv-curve")!;
    const fire = (type: string, x: number) => curve.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), { clientX: x, pointerId: 1 }));
    // plot area runs 38..628 px of the 640 px layout, over 121/24 s
    fire("pointerdown", 100 + 38);
    expect(seeks.at(-1)).toBe(0);
    fire("pointermove", 100 + 38 + 295);
    expect(seeks.at(-1)).toBeCloseTo(121 / 24 / 2, 6);
    expect(clip.frame).toBe(60);
    const n = seeks.length;
    fire("pointermove", 100 + 38 + 295); // the same frame again: no new seek
    expect(seeks).toHaveLength(n);
    fire("pointerup", 0);
    fire("pointermove", 100 + 100);
    expect(seeks).toHaveLength(n);
    fire("pointerdown", 100 + 900);
    expect(clip.frame).toBe(120);
  });

  test("a break marker is drawn on the curve with its label", async () => {
    const { scrubber } = await mount('break-frame="12" break-label="drift starts"');
    expect(scrubber.querySelector(".bpv-mark")).not.toBeNull();
    expect(scrubber.querySelector(".bpv-mark-label")!.textContent).toBe("drift starts");
    const cx = Number(scrubber.querySelector(".bpv-mark")!.getAttribute("cx"));
    const px = Number(scrubber.querySelector(".bpv-mark-line")!.getAttribute("x1"));
    expect(cx).toBe(px);
  });

  test("a break label that is too long for the plot is cut, and one near the right edge flips to the marker's left", async () => {
    const { scrubber } = await mount(`break-frame="110" break-label="${"long ".repeat(60)}"`);
    const label = scrubber.querySelector(".bpv-mark-label")!;
    expect(label.textContent!.length).toBeLessThanOrEqual(98);
    expect(label.textContent!.endsWith("…")).toBe(true);
    expect(label.getAttribute("text-anchor")).toBe("end");
  });

  test("a text table carries the same series", async () => {
    const { scrubber } = await mount();
    const rows = [...scrubber.querySelectorAll("details tbody tr")].map((r) => [...r.children].map((c) => c.textContent));
    expect(rows).toEqual([["0", "0.00", "0.2"], ["6", "0.25", "0.3"], ["12", "0.50", "0.1"], ["18", "0.75", "0.25"]]);
    expect(scrubber.querySelector("details summary")!.textContent).toBe("Values as a table");
    expect(scrubber.querySelector('[role="region"]')!.getAttribute("tabindex")).toBe("0");
  });

  test("a take with no series gets an honest empty state, not a blank box and not a slider", async () => {
    const { scrubber } = await mount("", { "/takes/a.json": take({ series: null }) });
    expect(scrubber.querySelector('[role="slider"]')).toBeNull();
    expect(scrubber.textContent).toMatch(/no per-frame measure/);
  });

  test("a series of nothing but gaps is an empty state too", async () => {
    const { scrubber } = await mount("", { "/takes/a.json": take({ series: [{ frame: 0, t: 0, mid: null }] }) });
    expect(scrubber.textContent).toMatch(/no per-frame measure/);
  });

  test("any other series can be passed in as a property, with its own measure", async () => {
    const { scrubber, slider } = await mount('measure="flow" measure-label="flow"');
    expect(scrubber.textContent).toMatch(/no per-frame measure/);
    scrubber.series = [{ t: 0, flow: 0.5 }, { t: 2, flow: 1.5 }];
    expect(slider().getAttribute("aria-valuetext")).toBe("frame 0 of 121, 0.00 s, flow 0.50");
    expect(scrubber.querySelectorAll("tbody tr")).toHaveLength(2);
  });

  test("a series point's time, not its frame number, places it on a re-timed copy", async () => {
    const { scrubber } = await mount("", { "/takes/a.json": take({ series: [{ frame: 9, t: 0.3, mid: 0.4 }, { frame: 99, t: 99, mid: 0.5 }] }) });
    const rows = [...scrubber.querySelectorAll("tbody tr")].map((r) => r.firstElementChild!.textContent);
    expect(rows).toEqual(["7", "120"]);
  });

  test("a scrubber written before its clip finds it when the clip appears", async () => {
    stubFetch({ "/takes/a.json": take() });
    document.body.innerHTML = '<bp-scrubber for="c"></bp-scrubber>';
    expect(document.querySelector("bp-scrubber")!.textContent).toMatch(/Loading/);
    document.body.insertAdjacentHTML("beforeend", '<bp-clip-compare id="c" src="/takes/a.json"></bp-clip-compare>');
    await settle();
    expect(document.querySelector('[role="slider"]')).not.toBeNull();
  });

  test("two scrubbers on two clips stay apart", async () => {
    stubFetch({ "/takes/a.json": take(), "/takes/b.json": take({ frames: 96 }) });
    document.body.innerHTML = `<bp-clip-compare id="x" src="/takes/a.json"></bp-clip-compare><bp-scrubber for="x"></bp-scrubber>
      <bp-clip-compare id="y" src="/takes/b.json"></bp-clip-compare><bp-scrubber for="y"></bp-scrubber>`;
    await settle();
    const [x, y] = [...document.querySelectorAll<BpClipCompare>("bp-clip-compare")];
    media.ready(x.querySelector("video")!);
    media.ready(y.querySelector("video")!);
    const [sx, sy] = [...document.querySelectorAll("bp-scrubber")].map((s) => s.querySelector('[role="slider"]')!);
    expect(sy.getAttribute("aria-valuemax")).toBe("95");
    x.seekFrame(30);
    expect([sx.getAttribute("aria-valuenow"), sy.getAttribute("aria-valuenow")]).toEqual(["30", "0"]);
    y.seekFrame(5);
    expect([sx.getAttribute("aria-valuenow"), sy.getAttribute("aria-valuenow")]).toEqual(["30", "5"]);
    expect(media.state(y.querySelector("video")!).seeks.at(-1)).toBeCloseTo(timeFor(5, 24), 12);
  });
});
