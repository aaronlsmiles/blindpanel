import { expect, test, type Page } from "@playwright/test";
import { expectAccessible, shot, state, watchConsole } from "./helpers.js";

// examples/rating-kit, which has marks configured
const BASE = "http://localhost:5313/";

const heading = (page: Page) => page.getByRole("heading", { level: 2 });
const marks = (page: Page) => page.locator('[data-bp="marks"]');
const answer = async (page: Page, looks: number, same: number) => {
  const sets = await page.locator("fieldset.bp-q").all();
  await sets[0].getByRole("radio").nth(looks - 1).check();
  await sets[1].getByRole("radio").nth(same - 1).check();
};
const toFirstClip = async (page: Page) => {
  await page.goto(BASE);
  await page.getByRole("button", { name: "Start" }).click();
  for (const n of [1, 2]) {
    await expect(heading(page)).toHaveText(`Practice ${n} of 2`);
    await answer(page, 3, 3);
    await page.getByRole("button", { name: "Next" }).click();
  }
  await expect(heading(page)).toHaveText("Clip 1 of 2");
};

test("marks: none in practice; ticks sit quietly under the questions, never answer them, and travel in the submission", async ({ page }, info) => {
  const c = watchConsole(page);
  const posted: string[] = [];
  page.on("request", (r) => r.method() === "POST" && posted.push(r.postData() ?? ""));
  await page.goto(BASE);
  await page.getByRole("button", { name: "Start" }).click();

  await expect(heading(page)).toHaveText("Practice 1 of 2");
  await expect(marks(page)).toHaveCount(0);
  await answer(page, 3, 3);
  await page.getByRole("button", { name: "Next" }).click();
  await answer(page, 3, 3);
  await page.getByRole("button", { name: "Next" }).click();

  await expect(heading(page)).toHaveText("Clip 1 of 2");
  await expect(marks(page)).toBeVisible();
  await expect(marks(page).getByText("Marks, not scored")).toBeVisible();
  const boxes = marks(page).getByRole("checkbox");
  await expect(boxes).toHaveCount(4);
  await expect(page.getByRole("checkbox", { name: "Standout" })).not.toBeChecked();
  // the marks follow the questions on the page, and are not a question
  const order = await page.locator(".bp-screen > fieldset").evaluateAll((els) => els.map((e) => e.className));
  expect(order).toEqual(["bp-q", "bp-q", "bp-marks"]);
  await expect(page.locator("fieldset.bp-q")).toHaveCount(2);
  await expectAccessible(page);
  await shot(page, info, "marks-1-clip");

  // ticking is native: it toggles, and answers nothing
  await page.getByRole("checkbox", { name: "Standout" }).check();
  await page.getByRole("checkbox", { name: "Poor" }).check();
  await expect(page.getByRole("button", { name: "Next" })).toBeDisabled();
  await shot(page, info, "marks-2-ticked");

  // 1–5 still answer the questions while a box has focus, and leave the box alone
  await page.getByRole("checkbox", { name: "Poor" }).focus();
  await page.keyboard.press("4");
  await page.keyboard.press("2");
  await expect(page.locator("fieldset.bp-q").nth(0).getByRole("radio").nth(3)).toBeChecked();
  await expect(page.locator("fieldset.bp-q").nth(1).getByRole("radio").nth(1)).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Poor" })).toBeChecked();
  // Space toggles the focused box (it is not the play key here)
  await page.keyboard.press("Space");
  await expect(page.getByRole("checkbox", { name: "Poor" })).not.toBeChecked();
  await page.keyboard.press("Space");
  await expect(page.getByRole("checkbox", { name: "Poor" })).toBeChecked();
  await expect(page.getByRole("button", { name: "Next" })).toBeEnabled();

  // a reload keeps them
  await page.reload();
  await expect(heading(page)).toHaveText("Clip 1 of 2");
  await expect(page.getByRole("checkbox", { name: "Standout" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Poor" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Snap at start or end: big" })).not.toBeChecked();
  expect(Object.values((await state(page)).marks)).toEqual([["standout", "poor"]]);

  // Next gives a clean clip; Back finds the first clip's marks as they were
  await page.getByRole("button", { name: "Next" }).click();
  await expect(heading(page)).toHaveText("Clip 2 of 2");
  await expect(boxes.filter({ has: page.locator(":checked") })).toHaveCount(0);
  await page.getByRole("checkbox", { name: "Snap at start or end: slight" }).check();
  await answer(page, 2, 1);
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByRole("checkbox", { name: "Standout" })).toBeChecked();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("checkbox", { name: "Snap at start or end: slight" })).toBeChecked();
  await page.getByRole("button", { name: "Next" }).click();

  await expect(heading(page)).toHaveText("Done: 2 clips rated");
  await page.getByRole("button", { name: "See where you land" }).click();
  await expect(page.getByRole("heading", { name: "Where you land" })).toBeFocused();
  await page.getByRole("button", { name: "Add my ratings to the public tally" }).click();
  await expect(page.getByText("Added. Thank you.")).toBeVisible();

  const sub = JSON.parse(posted.find((b) => b.includes('"format":"blindpanel/1"'))!);
  const [first, second] = sub.order.clips as string[];
  expect(sub.marks).toEqual({ clips: { [first]: ["standout", "poor"], [second]: ["snap-slight"] } });
  expect(sub.answers.clips[first]).toEqual({ look: 4, same: 2 });
  expect(sub.answers.clips[second]).toEqual({ look: 2, same: 1 });
  c.expectClean();
});

test("marks: a clip with nothing ticked sends no marks at all", async ({ page }) => {
  const posted: string[] = [];
  page.on("request", (r) => r.method() === "POST" && posted.push(r.postData() ?? ""));
  await toFirstClip(page);
  await answer(page, 3, 3);
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("checkbox", { name: "Poor" }).check();
  await page.getByRole("checkbox", { name: "Poor" }).uncheck();
  await answer(page, 3, 3);
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "See where you land" }).click();
  await page.getByRole("button", { name: "Add my ratings to the public tally" }).click();
  await expect(page.getByText("Added. Thank you.")).toBeVisible();
  expect(JSON.parse(posted.find((b) => b.includes('"format":"blindpanel/1"'))!)).not.toHaveProperty("marks");
});
