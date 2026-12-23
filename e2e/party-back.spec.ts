/** Real browser Back in a party: only a browser can refuse a history traversal. */
import { expect, test } from "@playwright/test";
import { seedPlayerName } from "./party-debug";
import { NOVA_QUIZ_HTML } from "./quiz-frame-helpers";

const GAME = "Drawphone";

test(
  "Back closes the game list, and asks before leaving the party",
  { tag: "@chromium" },
  async ({ context, page }) => {
    test.setTimeout(90_000);
    await seedPlayerName(context, "Ada");
    await page.route("https://drawphone.tannerkrewson.com/**", (route) =>
      route.fulfill({
        contentType: "text/html",
        headers: { "access-control-allow-origin": "*" },
        body: NOVA_QUIZ_HTML,
      }),
    );
    const lobby = page.getByRole("region", { name: "Invite your friends" });
    const dialog = page.getByRole("dialog", { name: "Leave the party?" });
    const browse = page.getByRole("button", { name: "Browse games" });

    await page.goto("/");
    await page.getByRole("link", { name: "Start party" }).click();
    await browse.click();
    await expect(page).toHaveURL(/\/party\?browse=true$/);
    await page.goBack();
    await expect(lobby).toBeVisible();
    await expect(page).toHaveURL(/\/party$/);
    await expect(dialog).toBeHidden();

    // Pick a game: Back from its details reopens the list.
    await browse.click();
    await page.getByRole("searchbox", { name: "Search games" }).fill(GAME);
    await page.getByRole("link", { name: GAME }).click();
    await expect(page.getByRole("heading", { name: GAME })).toBeVisible();
    await page.goBack();
    await page.getByRole("link", { name: GAME }).click();
    await page.getByRole("link", { name: "Back to category" }).click();
    await page.getByRole("link", { name: GAME }).click();
    await page.getByRole("button", { name: "Select game" }).click();
    await expect(lobby).toBeVisible();

    // The list left no entry behind, so one Back reaches home, and is refused.
    await page.goBack();
    await dialog.getByRole("button", { name: "Stay in party" }).click();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(/\/party$/);
    await expect(lobby).toBeVisible();

    await page.getByRole("button", { name: "Start game", exact: true }).click();
    await expect(page.getByTestId("party-play-view")).toBeVisible({ timeout: 60_000 });
    await page.goBack();
    await dialog.getByRole("button", { name: "Stay in party" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId("party-play-view")).toBeVisible();

    await page.goBack();
    await dialog.getByRole("button", { name: "Leave party" }).click();
    await expect(page.getByRole("link", { name: "Start party" })).toBeVisible();
    await expect(page).toHaveURL(/:2722\/$/);
  },
);
