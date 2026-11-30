// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { defineViewers } from "../src/viewers/index.js";
import type { BpClipCompare } from "../src/viewers/clip-compare.js";
import { timeFor } from "../src/viewers/clock.js";
import { fakeIntersection, fakeMedia, resetViewers, settle, stubFetch, take } from "./viewers-helpers.js";

let media: ReturnType<typeof fakeMedia>;
beforeAll(defineViewers);
beforeEach(() => { media = fakeMedia(); });
afterEach(resetViewers);

async function mount(html: string, files: Record<string, unknown> = { "/takes/a.json": take() }) {
  stubFetch(files);
  document.body.innerHTML = html;
  await settle();
  return [...document.querySelectorAll<BpClipCompare>("bp-clip-compare")];
}
const videos = (el: Element) => [...el.querySelectorAll("video")];
const log = (el: Element, type: string) => {
  const out: { t: number; frame: number }[] = [];
  el.addEventListener(type, (e) => out.push((e as CustomEvent).detail));
  return out;
};

describe("<bp-clip-compare> from a src alone", () => {
  test("renders the clip, its source panels, the controls, the credit and the caption", async () => {
    const [el] = await mount('<bp-clip-compare src="/takes/a.json"></bp-clip-compare>');
    const [v] = videos(el);
    expect(v.getAttribute("src")).toBe("http://localhost:3000/takes/clips/t1.mp4");
    expect(v.getAttribute("preload")).toBe("none");
    expect(v.getAttribute("poster")).toBe("http://localhost:3000/takes/p/t1.png");
    expect(v.hasAttribute("controls")).toBe(false);
    expect(v.muted).toBe(true);
    const imgs = [...el.querySelectorAll("img")];
    expect(imgs.map((i) => i.alt)).toEqual(["Source panel 1 of 2", "Source panel 2 of 2"]);
    expect(imgs.every((i) => i.getAttribute("loading") === "lazy")).toBe(true);
    expect([...el.querySelectorAll(".bpv-label")].map((l) => l.textContent)).toEqual(["Start", "End", "Clip"]);
    expect(el.querySelector(".bpv-panels")!.querySelectorAll("img")).toHaveLength(2);
    expect(el.querySelector(".bpv-clips")!.querySelectorAll("video")).toHaveLength(1);
    expect(el.querySelector(".bpv-credit")!.textContent).toBe("Made for tests · Nobody endorses this · original file");
    expect(el.querySelector(".bpv-credit a")!.getAttribute("href")).toBe("http://localhost:3000/takes/orig/t1.mp4");
    expect(el.querySelector("[data-bp-caption]")!.textContent).toBe("A caption from the take.");
    expect(el.querySelector("[data-bp-readout]")!.textContent).toBe("frame 0 / 121 · 0.00 s");
    expect(el.getAttribute("role")).toBe("group");
  });

  test("labels: one panel is Source, and the author's labels win", async () => {
    const [el] = await mount('<bp-clip-compare src="/takes/a.json" label="Mine"></bp-clip-compare>', { "/takes/a.json": take({ drawing_url: "d/one.png" }) });
    expect([...el.querySelectorAll(".bpv-label")].map((l) => l.textContent)).toEqual(["Source", "Mine"]);
    const [two] = await mount('<bp-clip-compare src="/takes/a2.json" src-b="/takes/b.json" label="Kling" label-b="Grok"></bp-clip-compare>', {
      "/takes/a2.json": take({ drawing_url: null }), "/takes/b.json": take({ take_id: "t2" }),
    });
    expect([...two.querySelectorAll(".bpv-label")].map((l) => l.textContent)).toEqual(["Kling", "Grok"]);
  });

  test("a label is not mistaken for the caption", async () => {
    const [el] = await mount('<bp-clip-compare src="/takes/a.json"></bp-clip-compare>');
    const cap = el.querySelector("[data-bp-caption]")!;
    expect(cap.classList.contains("bpv-label")).toBe(false);
    expect(cap.previousElementSibling!.classList.contains("bpv-credit")).toBe(true);
  });

  test("the toolbar: icon steps with names, a segmented speed, the readout last", async () => {
    const [el] = await mount('<bp-clip-compare src="/takes/a.json"></bp-clip-compare>');
    const bar = el.querySelector(".bpv-controls")!;
    expect([...bar.children].map((c) => c.className.split(" ").pop())).toEqual(["bpv-play", "bpv-step", "bpv-restart", "bpv-speeds", "bpv-readout"]);
    expect([...bar.querySelectorAll(".bpv-step button")].map((b) => [b.textContent, b.getAttribute("aria-label")])).toEqual([["‹", "Previous frame"], ["›", "Next frame"]]);
    expect([...bar.querySelectorAll(".bpv-speeds button")].map((b) => b.textContent)).toEqual(["0.25", "0.5", "1×"]);
    expect([...bar.querySelectorAll(".bpv-speeds button")].map((b) => b.getAttribute("aria-label"))).toEqual(["0.25×", "0.5×", "1×"]);
    expect(bar.querySelector('[data-act="restart"]')!.getAttribute("aria-label")).toBe("Play from the start");
  });

  test("only web links become links, and the take's text is never parsed as markup", async () => {
    const [el] = await mount('<bp-clip-compare src="/takes/a.json"></bp-clip-compare>', {
      "/takes/a.json": take({ original_url: "javascript:alert(1)", credit: "<b>x</b>", caption: "<img src=x onerror=alert(1)>" }),
    });
    expect(el.querySelector(".bpv-credit a")).toBeNull();
    expect(el.querySelector(".bpv-credit")!.textContent).toBe("<b>x</b> · Nobody endorses this");
    expect(el.querySelector("[data-bp-caption] img")).toBeNull();
  });

  test("no credit fields, no credit line", async () => {
    const [el] = await mount('<bp-clip-compare src="/takes/a.json"></bp-clip-compare>', {
      "/takes/a.json": take({ credit: null, credit_note: null, original_url: null, caption: null, drawing_url: null, poster_url: null }),
    });
    expect(el.querySelector(".bpv-credit")).toBeNull();
    expect(el.querySelector("[data-bp-caption]")).toBeNull();
    expect(el.querySelector("img")).toBeNull();
    expect(el.querySelector("video")!.hasAttribute("poster")).toBe(false);
  });

  test("a failed load says so and leaves what the author wrote", async () => {
    const [el] = await mount('<bp-clip-compare src="/takes/missing.json"><video controls src="x.mp4"></video></bp-clip-compare>');
    expect(el.getAttribute("data-bp-state")).toBe("error");
    expect(el.querySelector(".bpv-error")!.textContent).toMatch(/404/);
    expect(el.querySelector("video")!.hasAttribute("controls")).toBe(true);
  });
});

describe("<bp-clip-compare> enhancing server-rendered children", () => {
  const ssr = `<bp-clip-compare src="/takes/a.json"><figure>
    <video controls loop autoplay src="/clips/mine.mp4" width="160" height="90"></video>
    <img src="/d/mine.png" alt="My panel">
    <figcaption>My own words.</figcaption></figure></bp-clip-compare>`;

  test("keeps the author's media and caption, drops native controls, puts the controls above the caption", async () => {
    const [el] = await mount(ssr);
    const [v] = videos(el);
    expect(v.getAttribute("src")).toBe("/clips/mine.mp4");
    expect(["controls", "loop", "autoplay"].some((a) => v.hasAttribute(a))).toBe(false);
    expect(el.querySelectorAll("img")).toHaveLength(1);
    expect(el.querySelector("[data-bp-generated]")).toBeNull();
    const cap = el.querySelector("figcaption")!;
    expect(cap.textContent).toBe("My own words.");
    expect(cap.previousElementSibling!.classList.contains("bpv-credit")).toBe(true);
    expect(v.nextElementSibling!.classList.contains("bpv-controls")).toBe(true); // directly under the clip
  });

  test("a data-bp-caption child counts as the caption", async () => {
    const [el] = await mount('<bp-clip-compare src="/takes/a.json"><video src="/c.mp4"></video><p data-bp-caption>Words.</p></bp-clip-compare>');
    expect(el.querySelector("[data-bp-caption]")!.previousElementSibling!.className).toBe("bpv-credit");
    expect(el.querySelector("video")!.nextElementSibling!.className).toBe("bpv-controls");
    expect(el.querySelectorAll("[data-bp-caption]")).toHaveLength(1);
  });

  test("works with no src at all, from fps and frames attributes", async () => {
    const [el] = await mount('<bp-clip-compare fps="12" frames="30"><video controls src="/c.mp4"></video></bp-clip-compare>', {});
    expect(el.info).toMatchObject({ fps: 12, frames: 30, duration: 2.5 });
    expect(el.querySelector("[data-bp-readout]")!.textContent).toBe("frame 0 / 30 · 0.00 s");
  });

  test("the author's own aria-label is kept", async () => {
    const [el] = await mount('<bp-clip-compare aria-label="Mine" fps="24" frames="10"><video src="/c.mp4" aria-label="Mine too"></video></bp-clip-compare>', {});
    expect(el.getAttribute("aria-label")).toBe("Mine");
    expect(el.querySelector("video")!.getAttribute("aria-label")).toBe("Mine too");
  });
});

describe("the clock and its controls", () => {
  test("stepping seeks mid-frame, pauses, wraps, and announces the frame", async () => {
    const [el] = await mount('<bp-clip-compare src="/takes/a.json"></bp-clip-compare>');
    const [v] = videos(el);
    media.ready(v);
    const got = log(el, "bp-timeupdate");
    el.play();
    expect(v.paused).toBe(false);
    el.step(1);
    expect(v.paused).toBe(true);
    expect(media.state(v).seeks.at(-1)).toBeCloseTo(timeFor(1, 24), 12);
    expect(got.at(-1)).toEqual({ t: 1 / 24, frame: 1 });
    el.step(-2);
    expect(el.frame).toBe(120);
    expect(media.state(v).seeks.at(-1)).toBeCloseTo(timeFor(120, 24), 12);
    expect(el.querySelector("[data-bp-readout]")!.textContent).toBe("frame 120 / 121 · 5.00 s");
    el.step(1);
    expect(el.frame).toBe(0);
  });

  test("the buttons drive the same methods", async () => {
    const [el] = await mount('<bp-clip-compare src="/takes/a.json"></bp-clip-compare>');
    const [v] = videos(el);
    media.ready(v);
    const click = (sel: string) => el.querySelector<HTMLButtonElement>(sel)!.click();
    click('[data-act="next"]');
    click('[data-act="next"]');
    expect(el.frame).toBe(2);
    click('[data-act="prev"]');
    expect(el.frame).toBe(1);
    click('[data-act="play"]');
    expect(v.paused).toBe(false);
    expect(el.querySelector('[data-act="play"]')!.textContent).toBe("Pause");
    click('[data-act="play"]');
    expect(v.paused).toBe(true);
    click('[data-rate="0.25"]');
    expect(v.playbackRate).toBe(0.25);
    expect(el.querySelector('[data-rate="0.25"]')!.getAttribute("aria-pressed")).toBe("true");
    expect(el.querySelector('[data-rate="1"]')!.getAttribute("aria-pressed")).toBe("false");
    click('[data-act="restart"]');
    expect(media.state(v).seeks.at(-1)).toBeCloseTo(timeFor(0, 24), 12);
    expect(v.paused).toBe(false);
  });

  test("a seek before the clip has loaded starts it loading once, and lands on the latest target", async () => {
    const [el] = await mount('<bp-clip-compare src="/takes/a.json"></bp-clip-compare>');
    const [v] = videos(el);
    el.seekFrame(10);
    el.seekFrame(60);
    expect(media.state(v).loads).toBe(1);
    expect(v.getAttribute("preload")).toBe("auto");
    expect(media.state(v).seeks).toEqual([]);
    media.ready(v);
    expect(media.state(v).seeks).toEqual([timeFor(60, 24)]);
    expect(el.frame).toBe(60);
  });

  test("a bp-seek event seeks to the frame at that time", async () => {
    const [el] = await mount('<bp-clip-compare src="/takes/a.json"></bp-clip-compare>');
    const [v] = videos(el);
    media.ready(v);
    const got = log(el, "bp-timeupdate");
    el.dispatchEvent(new CustomEvent("bp-seek", { detail: { t: 1.5 } }));
    expect(media.state(v).seeks.at(-1)).toBeCloseTo(timeFor(36, 24), 12);
    expect(got.at(-1)).toEqual({ t: 1.5, frame: 36 });
    el.dispatchEvent(new CustomEvent("bp-seek", { detail: { t: 99 } }));
    expect(el.frame).toBe(120);
  });

  test("reaching the end stops playback, and Play then starts over", async () => {
    const [el] = await mount('<bp-clip-compare src="/takes/a.json"></bp-clip-compare>');
    const [v] = videos(el);
    media.ready(v);
    el.play();
    media.ended(v);
    expect(v.paused).toBe(true);
    expect(el.frame).toBe(120);
    Object.defineProperty(v, "ended", { configurable: true, get: () => true });
    el.play();
    expect(media.state(v).seeks.at(-1)).toBeCloseTo(timeFor(0, 24), 12);
  });
});

describe("two clips on one clock", () => {
  const files = {
    "/takes/a.json": take({ frames: 121 }),
    "/takes/b.json": take({ take_id: "t2", clip_url: "clips/t2.mp4", frames: 96, fps: 24, drawing_url: null, series: null }),
    "/takes/c.json": take({ take_id: "t3", clip_url: "clips/t3.mp4", frames: 30, fps: 12, drawing_url: null, series: null }),
  };

  test("each clip is put at the shared time by its own fps and frame count, a short one held on its last frame", async () => {
    const [el] = await mount('<bp-clip-compare src="/takes/a.json" src-b="/takes/c.json"></bp-clip-compare>', files);
    const [a, b] = videos(el);
    media.ready(a);
    media.ready(b);
    el.seekFrame(60); // 2.5 s: the 12 fps clip's whole length
    expect(media.state(a).seeks.at(-1)).toBeCloseTo(timeFor(60, 24), 12);
    expect(media.state(b).seeks.at(-1)).toBeCloseTo(timeFor(29, 12), 12);
    expect(el.querySelector("[data-bp-readout]")!.textContent).toBe("frame 60 / 121 · 2.50 s · B 29 / 30");
    expect(el.querySelector(".bpv-controls [data-act=restart]")!.getAttribute("aria-label")).toBe("Play both from the start");
    expect(el.querySelector(".bpv-controls [data-act=restart]")!.textContent).toBe("↺ Start");
    expect([...el.querySelectorAll(".bpv-label")].map((l) => l.textContent)).toEqual(["Start", "End", "Clip A", "Clip B"]);
    el.seekFrame(12);
    expect(media.state(b).seeks.at(-1)).toBeCloseTo(timeFor(12, 24), 12); // the same instant, in the 12 fps clip's frame 6
  });

  test("the clock runs to the longer clip, and the clips differing by a few frames stay on it", async () => {
    const [el] = await mount('<bp-clip-compare src="/takes/b.json" src-b="/takes/a.json"></bp-clip-compare>', files);
    expect(el.info).toMatchObject({ frames: 96, duration: 121 / 24 });
  });

  test("play and pause move both clips; the speed applies to both", async () => {
    const [el] = await mount('<bp-clip-compare src="/takes/a.json" src-b="/takes/b.json"></bp-clip-compare>', files);
    const [a, b] = videos(el);
    media.ready(a);
    media.ready(b);
    el.play();
    expect([a.paused, b.paused]).toEqual([false, false]);
    el.setRate(0.5);
    expect([a.playbackRate, b.playbackRate]).toEqual([0.5, 0.5]);
    el.pause();
    expect([a.paused, b.paused]).toEqual([true, true]);
  });
});

describe("many viewers on one page", () => {
  test("each owns its clock; the take file is fetched once", async () => {
    const f = stubFetch({ "/takes/a.json": take(), "/takes/b.json": take({ take_id: "t2", frames: 96 }) });
    document.body.innerHTML = [
      '<bp-clip-compare src="/takes/a.json"></bp-clip-compare>',
      '<bp-clip-compare src="/takes/b.json"></bp-clip-compare>',
      '<bp-clip-compare src="/takes/a.json"></bp-clip-compare>',
    ].join("");
    await settle();
    const [x, y, z] = [...document.querySelectorAll<BpClipCompare>("bp-clip-compare")];
    expect(f).toHaveBeenCalledTimes(2);
    for (const e of [x, y, z]) media.ready(videos(e)[0]);
    const seen = [log(x, "bp-timeupdate"), log(y, "bp-timeupdate"), log(z, "bp-timeupdate")];
    x.seekFrame(30);
    y.step(1);
    expect([x.frame, y.frame, z.frame]).toEqual([30, 1, 0]);
    expect(seen.map((s) => s.length)).toEqual([1, 1, 0]);
    x.play();
    expect(videos(y)[0].paused).toBe(true);
    expect(videos(z)[0].paused).toBe(true);
    // a timeupdate on one never reaches another's listener unless it is that element's
    expect(seen[1].at(-1)).toEqual({ t: 1 / 24, frame: 1 });
  });
});

describe("phone budget and motion", () => {
  test("never plays by itself; nothing starts without a click", async () => {
    const [el] = await mount('<bp-clip-compare src="/takes/a.json"></bp-clip-compare>');
    expect(videos(el)[0].paused).toBe(true);
  });

  test("a clip that scrolls out of view is paused", async () => {
    const io = fakeIntersection();
    const [el] = await mount('<bp-clip-compare src="/takes/a.json"></bp-clip-compare>');
    media.ready(videos(el)[0]);
    el.play();
    io.show(el, false);
    expect(videos(el)[0].paused).toBe(true);
  });

  test("autoplay is opt-in, starts when visible, and never under reduced motion", async () => {
    const io = fakeIntersection();
    const [el] = await mount('<bp-clip-compare autoplay src="/takes/a.json"></bp-clip-compare>');
    expect(videos(el)[0].paused).toBe(true);
    io.show(el, true);
    expect(videos(el)[0].paused).toBe(false);
    resetViewers();

    const io2 = fakeIntersection();
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce"), media: q, addEventListener() {}, removeEventListener() {} }));
    const [still] = await mount('<bp-clip-compare autoplay src="/takes/a.json"></bp-clip-compare>');
    io2.show(still, true);
    expect(videos(still)[0].paused).toBe(true);
  });

  test("an authored autoplay attribute counts as the opt-in, and is removed from the video", async () => {
    const io = fakeIntersection();
    const [el] = await mount('<bp-clip-compare src="/takes/a.json"><video autoplay src="/c.mp4"></video></bp-clip-compare>');
    expect(videos(el)[0].hasAttribute("autoplay")).toBe(false);
    io.show(el, true);
    expect(videos(el)[0].paused).toBe(false);
  });
});

test("registering twice is harmless", () => {
  expect(() => defineViewers()).not.toThrow();
  expect(customElements.get("bp-clip-compare")).toBeDefined();
});
