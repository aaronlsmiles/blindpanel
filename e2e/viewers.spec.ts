import { expect, test, type Page } from "@playwright/test";
import { expectAccessible, expectNoOverflow, readFrame, shot, watchConsole } from "./helpers.js";

const ORIGIN = "http://127.0.0.1:5314";
const BASE = `${ORIGIN}/examples/viewers/index.html`;
const WORST = `${ORIGIN}/examples/viewers/worst.html`;
const CLIPS = ["k2", "coupled", "ssr", "pair", "pair-fps", "m1", "m2", "m3"];

const ready = async (page: Page, ids = CLIPS) => {
  for (const id of ids) await expect(page.locator(`#${id}[data-bp-state=ready]`)).toHaveCount(1);
};
const frame = (page: Page, id: string) => page.evaluate((i) => (document.getElementById(i) as any).frame as number, id);
const paused = (page: Page, id: string, nth = 0) => page.evaluate(({ i, n }) => document.querySelectorAll<HTMLVideoElement>(`#${i} video`)[n].paused, { i: id, n: nth });

test.describe("each viewer mounts", () => {
  test("from a take file alone, and the page is clean, accessible and fits the screen", async ({ page }, info) => {
    const c = watchConsole(page);
    const mp4: string[] = [];
    page.on("request", (r) => r.url().endsWith(".mp4") && mp4.push(r.url()));
    await page.goto(BASE);
    await ready(page);

    const k2 = page.locator("#k2");
    await expect(k2.locator("video")).toHaveCount(1);
    await expect(k2.locator("video")).not.toHaveAttribute("controls", /.*/);
    await expect(k2.locator("video")).toHaveAttribute("preload", "none");
    await expect(k2.locator("video")).toHaveAttribute("poster", /poster-a\.png$/);
    await expect(k2.locator("img")).toHaveCount(2);
    await expect(k2.locator(".bpv-credit")).toContainText("Synthetic clip, CC0");
    await expect(k2.getByRole("link", { name: "original file" })).toHaveAttribute("href", /clip-a\.mp4$/);
    await expect(k2.locator("[data-bp-caption]")).toContainText("A dark bar crosses");
    await expect(k2.locator("[data-bp-readout]")).toHaveText("frame 0 / 121 · 0.00 s");
    for (const id of CLIPS) await expect(page.locator(`#${id} .bpv-controls`)).toHaveCount(1);
    await expect(page.locator("#pair video")).toHaveCount(2);
    await expect(page.locator("#pair .bpv-controls [data-act=restart]")).toHaveText("Play both from the start");

    // nothing is downloaded, and nothing plays, until someone asks
    expect(mp4).toEqual([]);
    for (const id of CLIPS) expect(await paused(page, id)).toBe(true);

    for (const s of ["coupled-scrub", "s1", "s2", "s3"]) await expect(page.locator(`#${s} [role=slider]`)).toBeVisible();
    await expectAccessible(page);
    await shot(page, info, "viewers-index");
    c.expectClean();
  });

  test("the server-rendered clip keeps its own video and caption, and loses the native controls", async ({ page }) => {
    await page.goto(BASE);
    await ready(page, ["ssr"]);
    const ssr = page.locator("#ssr");
    await expect(ssr.locator("video")).toHaveAttribute("src", "media/clip-b.mp4");
    await expect(ssr.locator("video")).not.toHaveAttribute("controls", /.*/);
    await expect(ssr.locator("#ssr-caption")).toHaveText("This caption was written into the page.");
    await expect(ssr.locator("[data-bp-readout]")).toHaveText("frame 0 / 96 · 0.00 s");
    // the controls and the credit come before the author's caption
    const order = await ssr.evaluate((el) => [...el.querySelector("figure")!.children].map((c) => c.className || c.tagName.toLowerCase()));
    expect(order.slice(-3)).toEqual(["bpv-controls", "bpv-credit", "figcaption"].map((x) => (x === "figcaption" ? "figcaption" : x)));
  });

  test("the reserved space does not change when the clip loads", async ({ page }) => {
    await page.goto(BASE);
    await ready(page, ["k2"]);
    const clip = page.locator("#k2");
    await clip.scrollIntoViewIfNeeded();
    const before = (await clip.boundingBox())!.height;
    await clip.getByRole("button", { name: "Next frame" }).click();
    expect(await readFrame(page, "#k2")).toBe(1);
    const after = (await clip.boundingBox())!.height;
    expect(Math.abs(after - before)).toBeLessThanOrEqual(1);
  });
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test("the server-rendered clip shows its video with native controls, its panel and its caption", async ({ page }) => {
    await page.goto(BASE);
    const v = page.locator("#ssr video");
    await expect(v).toHaveAttribute("controls", "");
    await expect(page.locator("#ssr img")).toHaveAttribute("alt", /square on a grid/);
    await expect(page.locator("#ssr figcaption")).toBeVisible();
    await expect(v).toBeVisible();
    await expect(page.locator("#ssr .bpv-controls")).toHaveCount(0);
    await expect(page.locator("#k2 video")).toHaveCount(0); // a src-only viewer has nothing to show without its script
  });
});

test("if the script never arrives, the server-rendered video still plays in the browser's own player", async ({ page }) => {
  await page.route("**/dist/viewers/index.js", (r) => r.abort());
  await page.goto(BASE);
  await expect(page.locator("#ssr .bpv-controls")).toHaveCount(0);
  const played = await page.evaluate(async () => {
    const el = document.querySelector<HTMLVideoElement>("#ssr video")!;
    await el.play();
    await new Promise((ok) => setTimeout(ok, 400));
    return { time: el.currentTime, controls: el.controls, w: el.videoWidth };
  });
  expect(played.controls).toBe(true);
  expect(played.w).toBe(160);
  expect(played.time).toBeGreaterThan(0.1);
});

test.describe("motion", () => {
  test("a clip that asks to autoplay does, when it is visible", async ({ page }) => {
    await page.goto(BASE);
    await ready(page, ["k2"]);
    await page.evaluate(() => {
      document.querySelector("main")!.insertAdjacentHTML("afterbegin", '<bp-clip-compare id="auto" autoplay src="takes/take-a.json"></bp-clip-compare>');
    });
    await expect.poll(() => paused(page, "auto")).toBe(false);
  });

  test.describe("with reduced motion", () => {
    test.use({ reducedMotion: "reduce" });
    test("nothing autoplays, even a clip that asks to; the playhead still follows a seek", async ({ page }) => {
      await page.goto(BASE);
      await ready(page, ["k2"]);
      await page.evaluate(() => {
        document.querySelector("main")!.insertAdjacentHTML("afterbegin", '<bp-clip-compare id="auto" autoplay src="takes/take-a.json"></bp-clip-compare>');
      });
      await ready(page, ["auto"]);
      await page.waitForTimeout(700);
      expect(await paused(page, "auto")).toBe(true);
      for (const id of CLIPS) expect(await paused(page, id)).toBe(true);

      const slider = page.locator('#coupled-scrub [role="slider"]');
      const x0 = await page.locator("#coupled-scrub .bpv-playhead").getAttribute("x1");
      await slider.focus();
      await page.keyboard.press("End");
      await expect(slider).toHaveAttribute("aria-valuenow", "120");
      expect(await page.locator("#coupled-scrub .bpv-playhead").getAttribute("x1")).not.toBe(x0);
      // nothing in the viewers animates by transition
      const moving = await page.evaluate(() =>
        [...document.querySelectorAll("bp-clip-compare *, bp-scrubber *")].filter((e) => parseFloat(getComputedStyle(e).transitionDuration) > 0).length);
      expect(moving).toBe(0);
    });
  });

  test("a clip that scrolls out of view is paused", async ({ page }) => {
    await page.goto(BASE);
    await ready(page);
    await page.locator("#k2").getByRole("button", { name: "Play", exact: true }).click();
    await expect.poll(() => paused(page, "k2")).toBe(false);
    await page.locator("#three-section").scrollIntoViewIfNeeded();
    await page.locator("#m3 video").scrollIntoViewIfNeeded();
    await expect.poll(() => paused(page, "k2")).toBe(true);
  });
});

test("three viewers on one page play and seek independently", async ({ page }) => {
  await page.goto(BASE);
  await ready(page);
  await page.locator("#three-section").scrollIntoViewIfNeeded();
  await page.locator("#s1 [role=slider]").focus();
  await page.keyboard.press("End");
  await expect.poll(() => frame(page, "m1")).toBe(120);
  await page.locator("#m2").getByRole("button", { name: "Next frame" }).click();
  await page.locator("#m2").getByRole("button", { name: "Next frame" }).click();
  expect(await frame(page, "m2")).toBe(2);
  await page.locator("#m3").getByRole("button", { name: "Play", exact: true }).click();
  await expect.poll(() => frame(page, "m3")).toBeGreaterThan(2);
  expect(await paused(page, "m3")).toBe(false);
  expect(await paused(page, "m1")).toBe(true);
  expect(await paused(page, "m2")).toBe(true);
  expect(await frame(page, "m1")).toBe(120);
  expect(await frame(page, "m2")).toBe(2);
  await expect(page.locator("#s1 [role=slider]")).toHaveAttribute("aria-valuenow", "120");
  await expect(page.locator("#s2 [role=slider]")).toHaveAttribute("aria-valuenow", "2");
  expect(await readFrame(page, "#m1")).toBe(120);
  expect(await readFrame(page, "#m2")).toBe(2);
  await page.locator("#m3").getByRole("button", { name: "Pause" }).click();
});

test("playing runs the frame counter forward and speed changes it", async ({ page }) => {
  await page.goto(BASE);
  await ready(page, ["k2"]);
  const clip = page.locator("#k2");
  await clip.scrollIntoViewIfNeeded();
  await clip.getByRole("button", { name: "Play", exact: true }).click();
  await expect.poll(() => frame(page, "k2")).toBeGreaterThan(5);
  await clip.getByRole("button", { name: "Pause" }).click();
  await expect.poll(() => paused(page, "k2")).toBe(true);
  await page.waitForTimeout(100);
  const f = await frame(page, "k2");
  await page.waitForTimeout(300);
  expect(await frame(page, "k2")).toBe(f);
  await clip.getByRole("button", { name: "0.25×" }).click();
  await expect(clip.getByRole("button", { name: "0.25×" })).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => document.querySelector<HTMLVideoElement>("#k2 video")!.playbackRate)).toBe(0.25);
});

test.describe("worst case", () => {
  test("a long caption wraps inside the page, and everything stays accessible and in view", async ({ page }, info) => {
    const c = watchConsole(page);
    await page.goto(WORST);
    await ready(page, ["caption", "one", "thirty"]);
    await expect(page.locator("#long-caption")).toContainText("Counterrevolutionaries");
    await expectNoOverflow(page);
    await expectAccessible(page);
    await shot(page, info, "viewers-worst");
    c.expectClean();
  });

  test("a take with no series says so, instead of an empty box", async ({ page }) => {
    await page.goto(WORST);
    await ready(page, ["one"]);
    await expect(page.locator("#one-scrub .bpv-empty")).toContainText("no per-frame measure");
    await expect(page.locator("#one-scrub [role=slider]")).toHaveCount(0);
    const box = (await page.locator("#one-scrub .bpv-empty").boundingBox())!;
    expect(box.height).toBeGreaterThan(100);
  });

  test("a one-frame clip: one frame, stepping stays on it, playing ends at once", async ({ page }) => {
    const c = watchConsole(page);
    await page.goto(WORST);
    await ready(page, ["one"]);
    const clip = page.locator("#one");
    await expect(clip.locator("[data-bp-readout]")).toHaveText("frame 0 / 1 · 0.00 s");
    await clip.getByRole("button", { name: "Next frame" }).click();
    await clip.getByRole("button", { name: "Previous frame" }).click();
    expect(await frame(page, "one")).toBe(0);
    expect(await readFrame(page, "#one")).toBe(0);
    await clip.getByRole("button", { name: "Play", exact: true }).click();
    await expect.poll(() => paused(page, "one")).toBe(true);
    expect(await frame(page, "one")).toBe(0);
    c.expectClean();
  });

  test("a thirty-second clip seeks to the frame under the pointer, and its break label stays inside the plot", async ({ page }) => {
    await page.goto(WORST);
    await ready(page, ["thirty"]);
    await page.locator("#thirty-scrub").scrollIntoViewIfNeeded();
    const svg = page.locator("#thirty-scrub svg");
    const box = (await svg.boundingBox())!;
    await page.mouse.click(box.x + 38 + 0.75 * (box.width - 50), box.y + 40);
    const want = Math.floor(0.75 * 720);
    await expect(page.locator("#thirty-scrub [role=slider]")).toHaveAttribute("aria-valuenow", String(want));
    expect(Math.abs((await readFrame(page, "#thirty")) - want)).toBeLessThanOrEqual(1);
    expect(await frame(page, "thirty")).toBe(want);
    const inside = await page.evaluate(() => {
      const svg = document.querySelector("#thirty-scrub svg")!.getBoundingClientRect();
      const t = document.querySelector("#thirty-scrub .bpv-mark-label")!.getBoundingClientRect();
      return t.left >= svg.left && t.right <= svg.right;
    });
    expect(inside).toBe(true);
    await expect(page.locator("#thirty-scrub [role=slider]")).toHaveAttribute("aria-valuetext", /^frame 540 of 720, 22\.50 s, mid-grey 0\.\d\d$/);
  });
});
