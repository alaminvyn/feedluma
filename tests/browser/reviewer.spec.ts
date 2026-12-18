import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("reviewer can inspect candidate, rejection evidence and issuer links without wallet", async ({ page }) => {
  await page.route("**/api/observation?*", async (route) => {
    const source = new URL(route.request().url()).searchParams.get("source");
    await route.fulfill({ json: {
      source, status: source === "un-coverage" ? "no-observation" : "live",
      value: source === "un-coverage" ? null : source === "un-cooking" ? "27" : "99.4",
    } });
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Change the source/);
  await expect(page.getByLabel("Application observation")).toContainText("99.4");
  await page.getByRole("link", { name: "Review a candidate" }).click();
  await page.locator("#evidence").getByRole("button", { name: "Clean cooking" }).click();
  await expect(page.getByRole("heading", { name: "Clean cooking", exact: true })).toBeVisible();
  await expect(page.locator("#evidence")).toContainText("27%");
  await expect(page.locator("#evidence")).toContainText("WHO clean cooking model");
  await expect(page.getByRole("link", { name: "Publisher data" })).toHaveAttribute("href", /EG_EGY_CLEAN/);
  await page.locator("#evidence").getByRole("button", { name: "Historical coverage" }).click();
  await expect(page.locator("#evidence")).toContainText("No observation returned");
  await expect(page.getByText("Reviewer mode · signing opens after deployment and fee verification.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Finalized route history" })).toBeVisible();
});

test("mobile handles publisher failures with labeled saved evidence and no overflow", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("**/api/observation?*", (route) => route.fulfill({ status: 502 }));
  await page.goto("/");
  await expect(page.locator("#evidence")).toContainText("Saved reference · live fetch unavailable");
  await page.locator("#evidence").getByRole("button", { name: "Historical coverage" }).click();
  await expect(page.locator("#evidence")).toContainText("0 records in the saved response");
  await expect(page.getByRole("link", { name: "Methodology" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(results.violations).toEqual([]);
});
