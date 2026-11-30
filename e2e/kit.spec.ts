import { expect, test, type Page } from "@playwright/test";
import { expectAccessible, shot, state, watchConsole } from "./helpers.js";

const BASE = "http://localhost:5313/";

const heading = (page: Page) => page.getByRole("heading", { level: 2 });
const answer = async (page: Page, looks: number, same: number) => {
  const sets = await page.locator("fieldset").all();
  await sets[0].getByRole("radio").nth(looks - 1).check();
  await sets[1].getByRole("radio").nth(same - 1).check();
};

test("practice, a stratified first block, captions and blocks of two, ending in a single-reference reading", async ({ page }, info) => {
  const c = watchConsole(page);
  const posted: string[] = [];
  page.on("request", (r) => r.method() === "POST" && posted.push(r.postData() ?? ""));
  await page.goto(BASE);
  await expect(heading(page)).toHaveText("A practice and blocks test study");
  await expect(page.getByText("Your answers may be published as open data.").first()).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("button", { name: "Start" }).click();

  // practice: marked, captioned, with the clip questions
  await expect(heading(page)).toHaveText("Practice 1 of 2");
  await expect(page.locator('[data-bp="practice"]')).toContainText("not saved or counted");
  await expect(page.locator(".bp-caption")).toHaveText("A grid of lines, blurring as it moves.");
  await expectAccessible(page);
  await shot(page, info, "kit-1-practice");
  await answer(page, 5, 5);
  await page.getByRole("button", { name: "Next" }).click();
  await expect(heading(page)).toHaveText("Practice 2 of 2");
  await expect(page.locator(".bp-caption")).toHaveText("A box on a plain ground.");
  await answer(page, 1, 1);
  await page.getByRole("button", { name: "Next" }).click();

  // the scored part starts: no marker, one clip from each group, each with its group's caption
  await expect(heading(page)).toHaveText("Clip 1 of 2");
  await expect(page.locator('[data-bp="practice"]')).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Back" })).toBeDisabled();
  const captions = new Set<string>();
  captions.add((await page.locator(".bp-caption").textContent()) ?? "");
  await shot(page, info, "kit-2-clip");
  await answer(page, 1, 2);
  await page.getByRole("button", { name: "Next" }).click();
  captions.add((await page.locator(".bp-caption").textContent()) ?? "");
  expect(captions).toEqual(new Set(["A box on a plain ground.", "A grid of lines, blurring as it moves."]));
  await answer(page, 2, 1);
  await page.getByRole("button", { name: "Next" }).click();

  // nothing about practice is kept in the browser
  const practiceCodes: string[] = await page.evaluate(async () => (await (await fetch("study.json")).json()).parts.practice.items.map((i: { code: string }) => i.code));
  const stored = await page.evaluate(() => JSON.stringify(Object.entries(localStorage)));
  for (const code of practiceCodes) expect(stored).not.toContain(code);
  expect((await state(page)).practice_done).toBe(true);

  // blocks of two: finish or rate two more, each block with its own end screen
  await expect(heading(page)).toHaveText("Done: 2 clips rated");
  await expect(page.getByText("The reference panel rated all 6. You can rate more first if you like.")).toBeVisible();
  await page.getByRole("button", { name: "Rate 2 more" }).click();
  await expect(heading(page)).toHaveText("Clip 3 of 4");
  await answer(page, 3, 4);
  await page.getByRole("button", { name: "Next" }).click();
  await answer(page, 4, 3);
  await page.getByRole("button", { name: "Next" }).click();
  await expect(heading(page)).toHaveText("Done: 4 clips rated");
  await expect(page.getByRole("button", { name: "Rate 2 more" })).toBeVisible();
  await page.getByRole("button", { name: "See where you land" }).click();

  // one reference rater: a direct reading, no panel table or panel alpha
  await expect(page.getByRole("heading", { name: "Where you land" })).toBeFocused();
  const headline = page.locator('[data-bp="headline"]').first();
  await expect(headline).toContainText("the reference rater");
  await expect(page.locator("body")).not.toContainText("Too few answers");
  await expect(page.locator("body")).not.toContainText("each rater against the others");
  await expect(page.locator("body")).not.toContainText("Krippendorff");
  await expectAccessible(page);
  await shot(page, info, "kit-3-results");

  await page.getByRole("button", { name: "Add my ratings to the public tally" }).click();
  await expect(page.getByText("Added. Thank you.")).toBeVisible();
  const body = posted.find((b) => b.includes('"format":"blindpanel/1"'))!;
  expect(JSON.parse(body).order.clips).toHaveLength(4);
  for (const code of practiceCodes) expect(body).not.toContain(code);
  c.expectClean();
});

test("a reload in the middle of practice starts practice again; after practice it resumes at the clips", async ({ page }) => {
  await page.goto(BASE);
  await page.getByRole("button", { name: "Start" }).click();
  await answer(page, 3, 3);
  await page.getByRole("button", { name: "Next" }).click();
  await expect(heading(page)).toHaveText("Practice 2 of 2");
  await page.reload();
  await expect(heading(page)).toHaveText("Practice 1 of 2");
  await expect(page.getByRole("button", { name: "Next" })).toBeDisabled();
  await answer(page, 3, 3);
  await page.getByRole("button", { name: "Next" }).click();
  await answer(page, 3, 3);
  await page.getByRole("button", { name: "Next" }).click();
  await answer(page, 2, 2);
  await page.getByRole("button", { name: "Next" }).click();
  await expect(heading(page)).toHaveText("Clip 2 of 2");
  await page.reload();
  await expect(heading(page)).toHaveText("Clip 2 of 2");
});
