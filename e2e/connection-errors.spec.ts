import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";

// Peer-reported errors are classified in the engine (engine.test.ts) and
// rendered in routes/party.test.tsx; this keeps the real join timeout.
test(
  "an unanswered invite times out, can be retried, and never leaks its secret",
  { tag: "@chromium" },
  async ({ page }) => {
    const secret = randomBytes(32).toString("base64url");
    const urls: string[] = [];
    page.on("request", (request) => urls.push(request.url()));
    page.on("websocket", (socket) => urls.push(socket.url()));

    // Real time until the clock is moved past the 15 s wait for a peer.
    await page.clock.install();
    await page.goto(`/party#secret=${secret}`);
    await expect.poll(() => page.url()).not.toContain("secret=");
    await page.getByLabel("Enter your name here").fill("Guest");
    await page.getByRole("button", { name: "Join party" }).click();
    // The state a joiner waits in; "Joining the party" before it is momentary.
    const waiting = page.getByText("Connecting to the host…");
    await expect(waiting).toBeVisible();
    await page.clock.fastForward(15_000);
    const failure = page.getByText("The party couldn't be set up");
    await expect(failure).toBeVisible();
    await expect(
      page.getByText("Couldn't reach anyone in this party.", { exact: false }),
    ).toBeVisible();

    await page.getByRole("button", { name: "Try again" }).click();
    await expect(waiting).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(failure).toBeHidden();

    expect(urls.some((url) => url.includes("/api/signal/"))).toBe(true);
    expect(urls.filter((url) => url.includes(secret))).toEqual([]);
  },
);
