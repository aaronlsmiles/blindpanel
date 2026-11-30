import { expect, test } from "@playwright/test";
import { readFrame, watchConsole } from "./helpers.js";

const BASE = "http://127.0.0.1:5314/examples/viewers/index.html";
const PLOT = { l: 38, r: 12 }; // the scrubber's margins, in px

test.beforeEach(async ({ page }) => {
  await page.goto(BASE);
  await expect(page.locator("#pair[data-bp-state=ready]")).toBeVisible();
  await expect(page.locator('#coupled-scrub [role="slider"]')).toBeVisible();
});

// "within one frame": a browser may land on the frame either side of the one asked for
const near = (got: number, want: number) => expect(Math.abs(got - want), `landed on ${got}, asked for ${want}`).toBeLessThanOrEqual(1);

test("clicking the scrubber lands the clip on the frame under the pointer", async ({ page }) => {
  const c = watchConsole(page);
  const svg = page.locator("#coupled-scrub svg");
  await svg.scrollIntoViewIfNeeded();
  const box = (await svg.boundingBox())!;
  for (const f of [0.5, 0.2, 0.9, 0.5]) {
    await page.mouse.click(box.x + PLOT.l + f * (box.width - PLOT.l - PLOT.r), box.y + box.height / 2);
    const want = Math.floor(f * 121);
    await expect(page.locator("#coupled-scrub [role=slider]")).toHaveAttribute("aria-valuenow", String(want));
    near(await readFrame(page, "#coupled"), want);
  }
  c.expectClean();
});

test("stepping one frame at a time lands on each frame, and wraps at both ends", async ({ page }) => {
  const clip = page.locator("#k2");
  await clip.scrollIntoViewIfNeeded();
  const next = clip.getByRole("button", { name: "Next frame" });
  const prev = clip.getByRole("button", { name: "Previous frame" });
  for (let n = 1; n <= 4; n++) {
    await next.click();
    near(await readFrame(page, "#k2"), n);
    await expect(clip.locator("[data-bp-readout]")).toContainText(`frame ${n} / 121`);
  }
  await prev.click();
  near(await readFrame(page, "#k2"), 3);
  for (let n = 3; n > 0; n--) await prev.click();
  await prev.click();
  near(await readFrame(page, "#k2"), 120);
  await expect(clip.locator("[data-bp-readout]")).toContainText("frame 120 / 121 · 5.00 s");
  await next.click();
  near(await readFrame(page, "#k2"), 0);
});

test("the keyboard seeks: a sample, a frame, the ends", async ({ page }) => {
  const slider = page.locator('#coupled-scrub [role="slider"]');
  await slider.focus();
  await page.keyboard.press("ArrowRight");
  await expect(slider).toHaveAttribute("aria-valuenow", "6");
  near(await readFrame(page, "#coupled"), 6);
  await page.keyboard.press("Shift+ArrowRight");
  await expect(slider).toHaveAttribute("aria-valuenow", "7");
  near(await readFrame(page, "#coupled"), 7);
  await page.keyboard.press("End");
  await expect(slider).toHaveAttribute("aria-valuenow", "120");
  near(await readFrame(page, "#coupled"), 120);
  await page.keyboard.press("Home");
  near(await readFrame(page, "#coupled"), 0);
});

test("two clips on one clock: each lands on its own frame, and the shorter one holds its last", async ({ page }) => {
  const pair = page.locator("#pair");
  await pair.scrollIntoViewIfNeeded();
  await page.evaluate(() => (document.querySelector("#pair") as any).seekFrame(100));
  near(await readFrame(page, "#pair", 0), 100);
  near(await readFrame(page, "#pair", 1), 95);
  await page.evaluate(() => (document.querySelector("#pair") as any).seekFrame(40));
  near(await readFrame(page, "#pair", 0), 40);
  near(await readFrame(page, "#pair", 1), 40);

  // 12 fps beside 24 fps: the same instant is a different frame number in each
  await page.evaluate(() => (document.querySelector("#pair-fps") as any).seekFrame(24));
  near(await readFrame(page, "#pair-fps", 0), 24);
  near(await readFrame(page, "#pair-fps", 1), 12);
});
