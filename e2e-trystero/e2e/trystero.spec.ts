// Real-browser integration tests through the local edge relay and WebRTC.
import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Browser, Page } from "@playwright/test";

interface PeerSummary {
  memberId: string;
  connectionId: string;
  displayName?: string;
  tunnelled?: boolean;
}

interface HarnessState {
  ready: boolean;
  appId: string;
  selfMemberId: string;
  selfConnectionId: string | null;
  connectionState: string;
  room: string | null;
  peers: PeerSummary[];
  signalingConnected: boolean | null;
  messages: Array<{ channel: string; senderMemberId: string; kind: string; size: number }>;
  progress: Array<{ dir: string; fraction: number; channel: string }>;
  pings: number[];
  tunnel: { starts: unknown[]; failures: string[] };
  outcomes: Array<{ outcome: string; msToConnect: number }>;
  errors: string[];
}

interface JoinOptions {
  room: string;
  partySecret: string;
  appId?: string;
  relayConnectTimeoutMs?: number;
  joinTimeoutMs?: number;
}

declare global {
  interface Window {
    __harness: {
      ready: boolean;
      createRoom: (options: JoinOptions) => Promise<string>;
      joinRoomByCode: (options: JoinOptions) => Promise<string>;
      leave: () => Promise<void>;
      sendStruct: () => Promise<void>;
      sendBinary: (bytes: Uint8Array) => Promise<void>;
      sendLarge: (size?: number) => Promise<void>;
      ping: () => Promise<number | null>;
      getState: () => HarnessState;
      randomRoom: () => string;
    };
  }
}

const JOINED = "joined";

function randRoom(): string {
  return `p1-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`;
}

async function openHarness(browser: Browser): Promise<Page> {
  const page = await browser.newPage();
  await page.goto("/");
  await page.waitForFunction(() => window.__harness?.ready === true);
  return page;
}

async function stateOf(page: Page): Promise<HarnessState> {
  return page.evaluate(() => window.__harness.getState());
}

async function waitPeers(page: Page, count: number, timeout = 120_000): Promise<void> {
  await page.waitForFunction(
    (expected) => window.__harness.getState().peers.length === expected,
    count,
    { timeout },
  );
}

async function waitMessages(page: Page, count: number, timeout = 30_000): Promise<void> {
  await page.waitForFunction(
    (expected) => window.__harness.getState().messages.length >= expected,
    count,
    { timeout },
  );
}

/** Join a room through the adapter; local signaling failures fail the test. */
async function enter(page: Page, options: JoinOptions, join: "create" | "join"): Promise<void> {
  const result = await page.evaluate(
    ([o, mode]) =>
      mode === "create" ? window.__harness.createRoom(o) : window.__harness.joinRoomByCode(o),
    [options, join] as const,
  );
  expect(result).toBe(JOINED);
}

test("two pages join through the Trystero adapter, exchange messages, ping, and leave", async ({
  browser,
}) => {
  // The secret turns on the tunnel fallback, as in a real party.
  const room = { room: randRoom(), partySecret: randomBytes(32).toString("base64url") };
  const p1 = await openHarness(browser);
  const p2 = await openHarness(browser);

  await enter(p1, room, "create");
  await enter(p2, room, "join");

  await Promise.all([waitPeers(p1, 1, 120_000), waitPeers(p2, 1, 120_000)]);

  const s1 = await stateOf(p1);
  const s2 = await stateOf(p2);
  expect(s1.peers).toHaveLength(1);
  expect(s2.peers).toHaveLength(1);
  expect(s1.peers[0]!.memberId).toBe(s2.selfMemberId);
  expect(s2.peers[0]!.memberId).toBe(s1.selfMemberId);
  expect(s1.connectionState).toBe("connected");
  expect(s1.signalingConnected).toBe(true);
  // A healthy pair stays on native WebRTC. fallback-peer-connection.test.ts
  // covers the fallback timer being cancelled when the channel opens.
  for (const page of [p1, p2]) {
    const { peers, tunnel } = await stateOf(page);
    expect(peers[0]?.tunnelled).toBe(false);
    expect(tunnel).toEqual({ starts: [], failures: [] });
    // The selected-pair stats may be unreadable, which reports "unknown".
    await expect
      .poll(async () => (await stateOf(page)).outcomes.map((o) => o.outcome).join())
      .toMatch(/^(direct|unknown)$/);
  }

  await p1.evaluate(() => window.__harness.sendStruct());
  await waitMessages(p2, 1);
  const afterStruct = await stateOf(p2);
  expect(afterStruct.messages[0]).toMatchObject({
    channel: "raw",
    senderMemberId: s1.selfMemberId,
    kind: "json",
  });

  const bytes: number[] = [];
  for (let i = 0; i < 256 * 1024; i += 1) {
    bytes.push(i % 251);
  }
  await p2.evaluate((payload) => window.__harness.sendBinary(new Uint8Array(payload)), bytes);
  await p1.waitForFunction(
    (size) =>
      window.__harness.getState().messages.some((m) => m.kind === "binary" && m.size === size),
    256 * 1024,
    { timeout: 30_000 },
  );

  const LARGE = 1024 * 1024;
  await p1.evaluate((size) => window.__harness.sendLarge(size), LARGE);
  const sentProgress = (await stateOf(p1)).progress.filter(
    (p) => p.dir === "send" && p.channel === "large",
  );
  expect(sentProgress.length).toBeGreaterThan(0);
  expect(sentProgress[sentProgress.length - 1]!.fraction).toBe(1);

  await p2.waitForFunction(
    (size) =>
      window.__harness.getState().messages.some((m) => m.channel === "large" && m.size === size),
    LARGE,
    { timeout: 60_000 },
  );
  const receivedProgress = (await stateOf(p2)).progress.filter(
    (p) => p.dir === "receive" && p.channel === "large",
  );
  expect(receivedProgress.length).toBeGreaterThan(0);
  expect(receivedProgress[receivedProgress.length - 1]!.fraction).toBe(1);

  const ping = await p1.evaluate(() => window.__harness.ping());
  expect(ping).not.toBeNull();

  await p1.evaluate(() => window.__harness.leave());
  await waitPeers(p2, 0, 30_000);
  const finalS1 = await stateOf(p1);
  expect(finalS1.connectionState).toBe("disconnected");
  await p2.evaluate(() => window.__harness.leave());
});
