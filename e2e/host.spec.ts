import { expect, test } from "@playwright/test";
import { expectAccessible, expectNoOverflow, shot, watchConsole } from "./helpers.js";

const BASE = "http://localhost:5315/";

test("a host page mounts the session and the results, and the opt-in reaches its API", async ({ page }, info) => {
  const c = watchConsole(page);
  const requests: string[] = [];
  page.on("request", (r) => requests.push(new URL(r.url()).pathname));
  await page.goto(BASE);
  await expect(page.getByRole("heading", { level: 1, name: "Rate three clips" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2 })).toHaveText("A three-clip test study");
  await expectAccessible(page);
  await shot(page, info, "host-1-intro");

  await page.getByRole("button", { name: "Start" }).click();
  for (;;) {
    const h = (await page.getByRole("heading", { level: 2 }).textContent()) ?? "";
    if (h.startsWith("Done")) break;
    for (const fs of await page.locator("fieldset").all()) await fs.getByRole("radio").nth(3).check();
    await page.getByRole("button", { name: "Next" }).click();
  }
  expect(requests).not.toContain("/reveal.json");
  expect(await page.content()).not.toMatch(/engine/i);

  await page.getByRole("button", { name: "See where you land" }).click();
  await expect(page.getByRole("heading", { name: "Where you land" })).toBeFocused();
  expect(requests).toContain("/reveal.json");
  // only the two clips this visitor was shown appear, and which two is random
  await expect(page.getByRole("cell", { name: /^Engine (Alpha|Beta|Gamma)$/ }).first()).toBeVisible();
  // the host's own page is still around the kit's
  await expect(page.getByRole("heading", { level: 1, name: "Rate three clips" })).toBeVisible();

  const sent = page.waitForResponse((r) => r.url().endsWith("/api/submit") && r.request().method() === "POST");
  const freshTally = page.waitForRequest((r) => /\/api\/tally\?fresh=[0-9a-f-]{36}$/.test(r.url()));
  await page.getByRole("button", { name: "Add my ratings to the public tally" }).click();
  expect((await sent).status()).toBe(200);
  await expect(page.getByText("Added. Thank you.")).toBeVisible();
  await freshTally;
  await expect(page.getByRole("heading", { name: "Other visitors" })).toBeVisible();
  await expectNoOverflow(page);
  await expectAccessible(page);
  await shot(page, info, "host-2-results");
  c.expectClean();
});
