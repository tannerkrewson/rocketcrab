/**
 * Three isolated browser contexts play nova-quiz with one player's WebRTC
 * forced onto edge tunnels. Requires the root dev stack: Nova on 2722,
 * runtime on 2723. Vite proxies /api to the local Worker.
 */
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Frame,
  type Page,
  type WebSocket,
} from "@playwright/test";
import { findRuntimeFrame } from "./runtime-helpers";
import {
  copyInvite,
  expectEveryoneInLobby,
  expectPlayViewOnAll,
  recordConsole,
  recordCopiedInvites,
  seedPartySource,
  seedPlayerName,
} from "./party-debug";
import { clickInGame, gameState, NOVA_QUIZ_HTML, waitForGameState } from "./quiz-frame-helpers";

const GAME_ID = "game_tunnel_quiz";
const PARTY_ORIGIN = "http://localhost:2722";

interface Player {
  context: BrowserContext;
  page: Page;
  /** Epoch ms of each `paired` frame received on a tunnel socket. */
  pairedAt: number[];
  /** URLs of sockets that received the edge's pairing confirmation. */
  pairedSockets: string[];
  /** All tunnel connection attempts, including retries and abandoned attempts. */
  tunnelSockets: string[];
}

async function newPlayer(browser: Browser, forced: boolean): Promise<Player> {
  const context = await browser.newContext({ baseURL: PARTY_ORIGIN });
  await recordCopiedInvites(context);
  await seedPlayerName(
    context,
    forced ? "Tunnelled" : `Player ${Math.random().toString(36).slice(2, 6)}`,
  );
  await context.addInitScript((forceTunnel: boolean) => {
    if (forceTunnel) {
      (window as unknown as { __NOVA_TEST_FORCE_TUNNEL__?: boolean }).__NOVA_TEST_FORCE_TUNNEL__ =
        true;
    }
  }, forced);
  const page = await context.newPage();
  const tunnelSockets: string[] = [];
  const pairedAt: number[] = [];
  const pairedSockets: string[] = [];
  page.on("websocket", (socket: WebSocket) => {
    if (!socket.url().includes("/api/tunnel/")) return;
    tunnelSockets.push(socket.url());
    socket.on("framereceived", (frame) => {
      if (frame.payload !== "paired") return;
      pairedAt.push(Date.now());
      pairedSockets.push(socket.url());
    });
  });
  return { context, page, tunnelSockets, pairedAt, pairedSockets };
}

/** The game frame inside one player's page (re-resolved after reloads). */
async function frameOf(player: Player): Promise<Frame> {
  let frame: Frame | undefined;
  await expect
    .poll(
      () => {
        frame = findRuntimeFrame(player.page);
        return frame !== undefined;
      },
      { timeout: 120_000 },
    )
    .toBe(true);
  return frame!;
}

/** The quizmaster's "(N/M answered)" hint, as text (empty if absent). */
async function answeredHint(frame: Frame): Promise<string> {
  return frame.evaluate(() => {
    const api = (window as unknown as { __runtimeApi: { getGameWindow(): Window | null } })
      .__runtimeApi;
    return api.getGameWindow()?.document.querySelector(".note")?.textContent ?? "";
  });
}

/** The answer rows of the revealed list, as text (one per answering player). */
async function revealedRows(frame: Frame): Promise<string[]> {
  return frame.evaluate(() => {
    const api = (window as unknown as { __runtimeApi: { getGameWindow(): Window | null } })
      .__runtimeApi;
    const doc = api.getGameWindow()?.document;
    return Array.from(
      doc?.querySelectorAll('[data-testid="answers-list"] li') ?? [],
      (item) => item.textContent ?? "",
    );
  });
}

// Disable retries so start stalls stay visible; party-lobby.spec.ts is the
// control for this forced-tunnel game flow.
test.describe.configure({ retries: 0 });

test("a 3-player party with one tunnelled player plays a state-mode game", async ({ browser }) => {
  test.setTimeout(180_000);
  const host = await newPlayer(browser, false);
  const joiner = await newPlayer(browser, false);
  const forced = await newPlayer(browser, true);
  const players = [host, joiner, forced];
  // A unique run id keeps each repeat's trace files apart (PLAY_TRACE_DIR).
  const run = Date.now().toString(36);
  const labels = ["host", "joiner", "forced"].map(
    (role) => `${browser.browserType().name()}-${role}-${run}`,
  );
  players.forEach((player, index) => recordConsole(player.page, labels[index]!));
  const pages = players.map((player, index) => ({ page: player.page, label: labels[index]! }));
  try {
    // Host starts a party with the sample game; the source is handed over
    // through sessionStorage exactly as the editor does it.
    await seedPartySource(host.page, GAME_ID, NOVA_QUIZ_HTML);
    await host.page.goto(`/party?gameId=${GAME_ID}&title=Nova%20Quiz`);

    const invite = await copyInvite(host.page);
    await joiner.page.goto(invite);
    const forcedJoinStart = Date.now();
    await forced.page.goto(invite);
    await expectEveryoneInLobby(players.map((player) => player.page));
    // Join-to-paired for the forced player: from its join to each tunnel's
    // `paired` frame (one tunnel per partner, so two frames).
    await expect.poll(() => forced.pairedAt.length, { timeout: 60_000 }).toBe(2);
    const pairedMs = forced.pairedAt.map((at) => at - forcedJoinStart);
    test.info().annotations.push({
      type: "join-to-paired-ms",
      description: pairedMs.join(","),
    });
    console.log(`JOIN_TO_PAIRED_MS ${JSON.stringify(pairedMs)}`);

    // Falling back is not an error to the players, and each side knows it is relayed.
    for (const player of players) {
      await expect(player.page.getByText("Couldn't connect to a player.")).toHaveCount(0);
      await expect
        .poll(() =>
          player.page.evaluate(() => {
            const debug = (window as { __NOVA_PARTY_DEBUG__?: () => { relayedPeers?: number } })
              .__NOVA_PARTY_DEBUG__;
            return debug?.().relayedPeers ?? 0;
          }),
        )
        .toBeGreaterThan(0);
    }

    const startButton = host.page.getByRole("button", { name: "Start game", exact: true });
    await expect(startButton).toBeEnabled({ timeout: 60_000 });
    await startButton.click();
    await expectPlayViewOnAll(pages);

    for (const player of players) {
      await waitForGameState(await frameOf(player), (s) => s.phase === "question", 120_000);
    }

    let quizmaster: Player | null = null;
    const answerers: Player[] = [];
    for (const player of players) {
      const state = await gameState(await frameOf(player));
      if (state?.revealButton) quizmaster = player;
      else answerers.push(player);
    }
    expect(quizmaster).not.toBeNull();
    // Start can commit a newer revision before an answer arrives. Retry a
    // stale_revision rejection as a player would, until both answers are visible.
    await expect
      .poll(
        async () => {
          for (const answerer of answerers) {
            await clickInGame(await frameOf(answerer), '[data-choice="1"]');
          }
          return answeredHint(await frameOf(quizmaster!));
        },
        { timeout: 120_000, intervals: [3_000] },
      )
      .toContain("2/2 answered");
    await clickInGame(await frameOf(quizmaster!), '[data-action="reveal"]');

    for (const player of players) {
      await waitForGameState(await frameOf(player), (s) => s.phase === "revealed", 120_000);
      const rows = await revealedRows(await frameOf(player));
      expect(rows).toHaveLength(2);
      for (const row of rows) expect(row).toContain("chose");
    }

    // WebSocket creation includes failed dial attempts. Check successful pairings
    // on both ends so a retry can't look like an extra tunnel.
    test.info().annotations.push({
      type: "tunnel-attempts",
      description: players.map((player) => player.tunnelSockets.length).join(","),
    });
    const hostWithForced = host.pairedSockets.filter((url) => forced.pairedSockets.includes(url));
    const joinerWithForced = joiner.pairedSockets.filter((url) =>
      forced.pairedSockets.includes(url),
    );
    expect(hostWithForced).toHaveLength(1);
    expect(joinerWithForced).toHaveLength(1);
    expect(hostWithForced[0]).not.toBe(joinerWithForced[0]);
  } finally {
    for (const player of players) await player.context.close();
  }
});
