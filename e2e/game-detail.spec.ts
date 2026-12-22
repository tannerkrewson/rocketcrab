import { expect, test } from "@playwright/test";

/**
 * The screenshot row must stay inside its column when images fail, the row
 * scrolls and the viewport changes. Block remote images to keep layout tests
 * independent of the network.
 */
test("the screenshot row scrolls and stays inside its column", async ({ page }) => {
  await page.route("**/*", (route) =>
    route.request().resourceType() === "image" ? route.abort() : route.continue(),
  );
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/game/drawphone");
  const row = page.getByTestId("screenshot-row");
  const column = page.locator(".mx-auto.max-w-2xl").first();
  await expect(row).toBeVisible();
  const expectRowFits = async () => {
    const width = await row.evaluate((el) => el.clientWidth);
    expect(width).toBeGreaterThan(0);
    expect(width).toBeLessThanOrEqual(await column.evaluate((el) => el.clientWidth));
  };

  await page.getByRole("button", { name: "More screenshots" }).click();
  await expect.poll(() => row.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  await expect(page.getByRole("button", { name: "Previous screenshots" })).toBeVisible();
  await expectRowFits();

  await page.setViewportSize({ width: 600, height: 720 });
  await expect.poll(() => column.evaluate((el) => el.clientWidth)).toBeLessThanOrEqual(600);
  await expectRowFits();
});
