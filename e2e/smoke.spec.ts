import { expect, test } from "@playwright/test";

test("Nova home page renders with the primary actions", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { level: 1 })).toContainText("rocketcrab.com");
  await expect(page.getByRole("link", { name: "Join party" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Start party" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Build a game" })).toBeVisible();
  await expect(page.getByRole("link", { name: "My games" })).toBeVisible();
});

test(
  "launches on the home and Nova pages, then returns for another launch",
  { tag: "@chromium" },
  async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/");
    const launch = page.getByRole("button", { name: "Launch rocketcrab" });
    // The launching element is the button's direct child; it wraps the crab and its flame.
    const crab = launch.locator(":scope > span");
    await launch.click();
    await expect(crab).toHaveClass(/rc-logo-launch/);
    await expect(page).toHaveURL(/\/$/);
    await expect(crab).not.toHaveClass(/rc-logo-launch/);

    await launch.press("Enter");
    await expect(crab).toHaveClass(/rc-logo-launch/);
    await page.getByRole("link", { name: "Build a game" }).click();
    await expect(page).toHaveURL(/\/build$/);
    await expect(crab).not.toHaveClass(/rc-logo-launch/);
    await launch.click();
    await expect(crab).toHaveClass(/rc-logo-launch/);

    // Changing the preference during takeoff cancels the motion and resets the button.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(crab).not.toHaveClass(/rc-logo-launch/);
    await launch.click();
    await expect(crab).toHaveCSS("animation-name", "none");
    await expect(page).toHaveURL(/\/build$/);
  },
);
