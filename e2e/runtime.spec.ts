/**
 * Exercise the runtime through a Nova-origin host in each engine: execution,
 * reporting, lifecycle, and isolation. Bootstrap validation, heartbeats and
 * instance replacement are covered by apps/runtime's unit tests.
 */
import { expect, test } from "@playwright/test";
import {
  NOVA_ORIGIN,
  findRuntimeFrame,
  RUNTIME_ORIGIN,
  fixture,
  gameState,
  harnessEvents,
  installHarness,
  loadGame,
  runtimeInternals,
} from "./runtime-helpers";

test("a pasted HTML document starts, reloads into a clean frame, and is destroyed", async ({
  page,
}) => {
  await installHarness(page);
  await loadGame(page, {
    gameId: "game-hello",
    gameSource: fixture("hello.html"),
    gameTitle: "Host Title",
  });
  const started = {
    inlineClassic: true,
    moduleRan: true,
    registered: true,
    novaVersion: 1,
    bridgeVersion: 1,
    bootCount: 1,
  };
  await expect.poll(() => gameState(page)).toMatchObject(started);
  const registration = (await harnessEvents(page)).find((e) => e.type === "game.registration");
  expect(registration?.title).toBe("Hello Game");
  expect(registration?.gameVersion).toBe("1.0.0");
  expect(registration?.gameId).toBe("game-hello");

  const lifecycle = async () =>
    (await harnessEvents(page)).filter((e) => e.type === "game.lifecycle").map((e) => e.event);
  await page.evaluate(() =>
    (window as unknown as { __harness: { reload(): void } }).__harness.reload(),
  );
  await expect.poll(lifecycle).toContain("reloaded");
  // The boot count lives on the game's window, so a reused frame would show 2.
  await expect.poll(() => gameState(page)).toMatchObject(started);

  // The runtime origin is shared by every game and must hold nothing of ours.
  const runtime = findRuntimeFrame(page)!;
  const stored = await runtime.evaluate(async () => ({
    localStorageKeys: Object.keys(localStorage),
    cookies: document.cookie,
    indexedDbs: (await indexedDB.databases()).map((db) => db.name),
    hasServiceWorker: navigator.serviceWorker.controller !== null,
  }));
  expect(stored).toEqual({
    localStorageKeys: [],
    cookies: "",
    indexedDbs: [],
    hasServiceWorker: false,
  });

  await page.evaluate(() =>
    (window as unknown as { __harness: { destroy(): void } }).__harness.destroy(),
  );
  await expect.poll(lifecycle).toContain("destroyed");
  const internals = await runtimeInternals(page);
  expect(internals.hasFrame).toBe(false);
  expect(internals.activeInstanceCount).toBe(0);
  const hookGone = await runtime.evaluate(
    () => (window as unknown as { __novaRuntime?: unknown }).__novaRuntime === undefined,
  );
  expect(hookGone).toBe(true);
});

test("a game can download a generated file", async ({ page }) => {
  await installHarness(page);
  await loadGame(page, {
    gameId: "game-download",
    gameSource: `<!doctype html>
      <a id="export" download="scores.txt">Download scores</a>
      <script>
        document.getElementById("export").href = URL.createObjectURL(
          new Blob(["Score: 10"], { type: "text/plain" }),
        );
      </script>`,
  });

  const downloadEvent = page.waitForEvent("download");
  await page
    .frameLocator(`iframe[src="${RUNTIME_ORIGIN}/"]`)
    .frameLocator('iframe[title="game sandbox"]')
    .getByRole("link", { name: "Download scores" })
    .click();
  const download = await downloadEvent;
  expect(download.suggestedFilename()).toBe("scores.txt");
  expect(await download.failure()).toBeNull();
});

test("remote dependencies run without rewriting", async ({ page }) => {
  // Stand in for the CDN, so the test needs no internet access.
  await page.route("https://cdn.jsdelivr.net/**", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      headers: { "access-control-allow-origin": "*" },
      body: 'export const v4 = () => "from-cdn";',
    }),
  );
  await installHarness(page);
  await loadGame(page, {
    gameId: "game-remote",
    gameSource: fixture("remote.html"),
  });
  await expect.poll(async () => (await gameState(page))?.remoteDep).toBe("from-cdn");
});

test("runtime errors, rejections, and console entries appear in Nova", async ({ page }) => {
  await installHarness(page);
  await loadGame(page, {
    gameId: "game-errors",
    gameSource: fixture("errors.html"),
  });

  // The reports arrive independently, in any order.
  const reports = async () =>
    (await harnessEvents(page)).map((e) => `${String(e.type)}: ${String(e.message)}`).join("\n");
  await expect.poll(reports).toMatch(/^runtime\.error: .*game exploded/m);
  await expect.poll(reports).toMatch(/^runtime\.error: .*Unhandled rejection/m);
  await expect.poll(reports).toMatch(/^runtime\.console: .*hello from the game/m);
});

test("malicious game cannot reach the host origin or disable the stop control", async ({
  page,
}) => {
  await installHarness(page);
  await loadGame(page, {
    gameId: "game-malicious",
    gameSource: fixture("malicious.html"),
  });
  await expect.poll(async () => (await gameState(page))?.malicious).toBeTruthy();
  const m = (await gameState(page))?.malicious as Record<string, string>;
  expect(m.topDom).toContain("blocked");
  expect(m.topStorage).toContain("blocked");
  expect(m.topNav).toContain("blocked");
  expect(m.disableStop).toContain("blocked");
  expect(m.runtimePageDom).toBe(true); // same-origin with the runtime page
  expect(page.url()).toBe(NOVA_ORIGIN + "/");
});
