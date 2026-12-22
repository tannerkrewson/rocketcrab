import { afterEach, describe, expect, it, vi } from "vitest";
import { MINT_TTL_SECONDS, dropPort53, isPort53IceUrl } from "./turn";
import edge, { rateLimitClient, type EdgeEnv } from "./worker";

const ORIGIN = "https://rocketcrab.com";
const BASE_ENV: EdgeEnv = {};
const TURN_ENV: EdgeEnv = { ...BASE_ENV, TURN_KEY_ID: "key-id", TURN_KEY_API_TOKEN: "secret" };

function call(path: string, init: RequestInit & { origin?: string | null } = {}, env = BASE_ENV) {
  const headers = new Headers(init.headers);
  if (init.origin !== null) headers.set("Origin", init.origin ?? ORIGIN);
  headers.set("CF-Connecting-IP", "203.0.113.7");
  return edge.fetch(
    new Request(`https://rocketcrab.com${path}`, { method: "POST", ...init, headers }),
    env,
  );
}

const OOC_ROOM = { endpoint: "ooc-rocketcrab", body: { game: "story" } };

function relay(body: unknown, env = BASE_ENV) {
  return call("/api/relay", { body: JSON.stringify(body) }, env);
}

async function errorCode(response: Response) {
  return ((await response.json()) as { error: { code: string } }).error.code;
}

function mockFetch(response: Response | Error) {
  const fetchMock = vi.fn((_url: RequestInfo | URL, _init?: RequestInit) =>
    response instanceof Error ? Promise.reject(response) : Promise.resolve(response),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

it.each([
  ["US", "NY", "", 204],
  ["CA", "ON", "", 204],
  ["CA", "QC", "", 403],
  ["CA", undefined, "", 403],
  ["GB", undefined, "", 403],
  ["FR", undefined, "", 403],
  ["CH", undefined, "", 403],
  ["US", "NY", "1", 403],
  [undefined, undefined, "", 403],
] as const)(
  "checks replay eligibility for %s %s with GPC %s",
  async (country, regionCode, gpc, status) => {
    const request = new Request(`${ORIGIN}/api/replay`, {
      headers: { "Sec-Fetch-Site": "same-origin", "Sec-GPC": gpc },
    });
    const response = await edge.fetch(
      Object.assign(request, { cf: { country, regionCode } }),
      BASE_ENV,
    );
    expect(response.status).toBe(status);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.text()).toBe("");
  },
);

describe("gate", () => {
  it("rejects missing and unlisted origins without CORS headers", async () => {
    for (const origin of [null, "https://evil.example"]) {
      const response = await call("/api/turn", { origin }, TURN_ENV);
      expect(response.status).toBe(403);
      expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
    }
  });

  it("accepts same-origin no-referrer requests without enabling CORS", async () => {
    const sameOrigin = await call("/api/relay", {
      origin: "null",
      headers: { "Sec-Fetch-Site": "same-origin" },
      body: "invalid JSON",
    });
    expect(sameOrigin.status).toBe(400);
    const crossOrigin = await call("/api/relay", {
      origin: "null",
      headers: { "Sec-Fetch-Site": "cross-site" },
      body: "invalid JSON",
    });
    expect(crossOrigin.status).toBe(403);
  });

  it("does not accept a foreign Origin or answer CORS preflights", async () => {
    const foreign = await call("/api/turn", {
      origin: "https://elsewhere.example",
      headers: { "Sec-Fetch-Site": "same-origin" },
    });
    expect(foreign.status).toBe(403);
    const preflight = await call("/api/turn", { method: "OPTIONS" });
    expect(preflight.status).toBe(405);
    expect(preflight.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("allows only POST and known paths", async () => {
    expect((await call("/api/relay", { method: "GET" })).status).toBe(405);
    expect((await call("/nope")).status).toBe(404);
    expect((await call("/api/turn/")).status).toBe(500);
  });

  it("rate limits per route and IP with Retry-After", async () => {
    const keys: string[] = [];
    const env: EdgeEnv = {
      ...BASE_ENV,
      RATE_LIMITER: {
        limit: ({ key }) => {
          keys.push(key);
          return Promise.resolve({ success: false });
        },
      },
    };
    const fetchMock = mockFetch(new Response("{}"));
    const turn = await call("/api/turn", {}, { ...TURN_ENV, RATE_LIMITER: env.RATE_LIMITER });
    const roomRelay = await relay(OOC_ROOM, env);
    for (const response of [turn, roomRelay]) {
      expect(response.status).toBe(429);
      expect(response.headers.get("Retry-After")).toBe("60");
      expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
    }
    expect(keys).toEqual(["turn:203.0.113.7", "relay:203.0.113.7"]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("charges signal and tunnel to the bulk budget, never the strict one", async () => {
    const strict = vi.fn(async () => ({ success: false }));
    const bulk = vi.fn(async (_options: { key: string }) => ({ success: true }));
    const forward = {
      idFromName: (name: string) => name,
      get: () => ({ fetch: async () => new Response("ok") }),
    };
    const env: EdgeEnv = {
      ...BASE_ENV,
      RATE_LIMITER: { limit: strict },
      BULK_RATE_LIMITER: { limit: bulk },
      SIGNAL_HUB: forward,
      TUNNEL_PAIR: forward,
    };
    const upgrade = { method: "GET", headers: { Upgrade: "websocket" } };
    expect((await call(`/api/signal/${"a".repeat(32)}`, upgrade, env)).status).toBe(200);
    expect((await call(`/api/tunnel/${"b".repeat(64)}`, upgrade, env)).status).toBe(200);
    expect((await call("/api/log", { body: "{}" }, env)).status).toBe(404);
    expect(strict).not.toHaveBeenCalled();
    expect(bulk.mock.calls.map(([arg]) => arg.key)).toEqual([
      "signal:203.0.113.7",
      "tunnel:203.0.113.7",
    ]);
  });

  it.each([
    ["203.0.113.7", "203.0.113.7"],
    ["::ffff:203.0.113.7", "203.0.113.7"],
    ["2001:db8:a:b:1:2:3:4", "2001:db8:a:b::/64"],
    ["2001:DB8:000a:b:ffff::1", "2001:db8:a:b::/64"],
    ["2001:db8::1", "2001:db8:0:0::/64"],
    ["2001:db8::a:b:c:d:e", "2001:db8:0:a::/64"],
    ["::1", "0:0:0:0::/64"],
  ])("counts %s as rate-limit client %s", (ip, client) => {
    expect(rateLimitClient(ip)).toBe(client);
  });

  it("fails open when the rate limiter itself fails", async () => {
    mockFetch(Response.json({ gameCode: "ABCD" }));
    const env: EdgeEnv = {
      ...BASE_ENV,
      RATE_LIMITER: { limit: () => Promise.reject(new Error("down")) },
    };
    expect((await relay(OOC_ROOM, env)).status).toBe(200);
  });
});

describe("external-game room relay", () => {
  it("forwards the supported game and fixed version and passes JSON through", async () => {
    const fetchMock = mockFetch(Response.json({ gameCode: "ABCD" }));
    const response = await relay({
      endpoint: "ooc-rocketcrab",
      body: { game: "story", version: 20, extra: "ignored" },
    });
    expect(await response.json()).toEqual({ gameCode: "ABCD" });
    expect(fetchMock).toHaveBeenCalledWith("https://outofcontext.party/api/v1/rocketcrab", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: '{"game":"story","version":1}',
      redirect: "manual",
      signal: expect.any(AbortSignal),
    });
  });

  it("creates private rooms with fixed bodies and forwards only a listed game", async () => {
    const fetchMock = mockFetch(Response.json({ roomCode: "ABCD" }));
    const response = await relay({
      endpoint: "jklm-room",
      body: { game: "popsauce", isPublic: true, name: "x" },
    });
    expect(await response.json()).toEqual({ roomCode: "ABCD" });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://jklm.fun/api/startRoom");
    expect(JSON.parse(String(init?.body))).toEqual({
      name: "Rocketcrab",
      isPublic: false,
      gameId: "popsauce",
      creatorUserToken: expect.stringMatching(/^[0-9a-f]{16}$/),
    });
    for (const body of [undefined, null, {}, { game: "story" }, { game: 1 }]) {
      expect(await errorCode(await relay({ endpoint: "jklm-room", body }))).toBe("invalid_params");
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("wraps non-JSON upstream bodies", async () => {
    mockFetch(new Response("ROOM"));
    expect(await (await relay(OOC_ROOM)).json()).toEqual({ raw: "ROOM" });
  });

  it("follows netgames.io redirects and validates the game id", async () => {
    const fetchMock = mockFetch(new Response(""));
    fetchMock.mockResolvedValueOnce(Response.redirect("https://netgames.io/games/avalon/ROOM"));
    const response = await relay({ endpoint: "netgamesio-new", urlId: "avalon" });
    expect(await response.json()).toEqual({ url: "https://netgames.io/games/avalon/ROOM" });
    expect(fetchMock).toHaveBeenCalledWith("https://netgames.io/games/avalon/new", {
      redirect: "manual",
      signal: expect.any(AbortSignal),
    });

    for (const urlId of [undefined, "../admin", "a/b", "unlisted"]) {
      expect(await errorCode(await relay({ endpoint: "netgamesio-new", urlId }))).toBe(
        "invalid_params",
      );
    }
  });

  it("never follows a POST endpoint's redirect", async () => {
    mockFetch(Response.redirect("https://elsewhere.example/room"));
    const response = await relay(OOC_ROOM);
    expect(response.status).toBe(502);
    expect(await errorCode(response)).toBe("upstream_error");
  });

  it("does not follow a redirect leaving the allowlisted origin", async () => {
    const fetchMock = mockFetch(Response.redirect("https://elsewhere.example/room"));
    const response = await relay({ endpoint: "netgamesio-new", urlId: "avalon" });
    expect(response.status).toBe(502);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("caps relay bodies and sends uncached JSON", async () => {
    const fetchMock = mockFetch(new Response("x".repeat(65_537)));
    const tooLarge = await relay({ ...OOC_ROOM, body: "x".repeat(1_024) });
    expect(tooLarge.status).toBe(413);
    expect(fetchMock).not.toHaveBeenCalled();
    const upstreamTooLarge = await relay(OOC_ROOM);
    expect(upstreamTooLarge.status).toBe(502);
    expect(upstreamTooLarge.headers.get("Cache-Control")).toBe("no-store");
    expect(upstreamTooLarge.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });

  it("rejects bad envelopes and unknown endpoints without fetching", async () => {
    const fetchMock = mockFetch(new Response("{}"));
    expect(await errorCode(await call("/api/relay", { body: "nope" }))).toBe("invalid_json");
    expect(await errorCode(await relay([1]))).toBe("invalid_body");
    expect(await errorCode(await relay({ endpoint: "toString" }))).toBe("unknown_endpoint");
    expect(await errorCode(await relay({ endpoint: "https://evil.example" }))).toBe(
      "unknown_endpoint",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("maps upstream failures to 502", async () => {
    mockFetch(new Response("", { status: 500 }));
    expect(await errorCode(await relay(OOC_ROOM))).toBe("upstream_error");
    mockFetch(new Error("offline"));
    expect(await errorCode(await relay(OOC_ROOM))).toBe("upstream_unavailable");
  });
});

describe("TURN mint", () => {
  const ICE = {
    iceServers: [
      { urls: ["stun:stun.cloudflare.com:3478", "stun:stun.cloudflare.com:53"] },
      {
        urls: ["turn:turn.cloudflare.com:3478?transport=udp", "turn:turn.cloudflare.com:53"],
        username: "u",
        credential: "c",
      },
      { urls: "turns:turn.cloudflare.com:5349|443?transport=tcp", username: "u", credential: "c" },
    ],
  };

  it("fails loudly without secrets", async () => {
    expect(await errorCode(await call("/api/turn"))).toBe("worker_misconfigured");
  });

  it("requires configured verification when enabled", async () => {
    const fetchMock = mockFetch(Response.json(ICE));
    const response = await call("/api/turn", {}, { ...TURN_ENV, TURNSTILE_REQUIRED: "true" });
    expect(await errorCode(response)).toBe("worker_misconfigured");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("verifies the token, hostname, and action before minting", async () => {
    const env = { ...TURN_ENV, TURNSTILE_SECRET_KEY: "widget-secret" };
    const fetchMock = mockFetch(Response.json(ICE));
    const init = { headers: { "X-Turnstile-Token": "widget-token" } };
    expect((await call("/api/turn", {}, env)).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
    for (const result of [
      { success: false },
      { success: true, hostname: "elsewhere.example", action: "mint_turn" },
      { success: true, hostname: "rocketcrab.com", action: "something_else" },
    ]) {
      fetchMock.mockResolvedValueOnce(Response.json(result));
      expect((await call("/api/turn", init, env)).status).toBe(403);
    }
    expect(fetchMock).toHaveBeenCalledTimes(3);
    fetchMock.mockResolvedValueOnce(
      Response.json({ success: true, hostname: "rocketcrab.com", action: "mint_turn" }),
    );
    expect((await call("/api/turn", init, env)).status).toBe(200);
    expect(fetchMock).toHaveBeenNthCalledWith(
      4,
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      expect.objectContaining({
        body: JSON.stringify({ secret: "widget-secret", response: "widget-token" }),
      }),
    );
  });

  it("mints a 4 h credential with the secret only in the auth header", async () => {
    const fetchMock = mockFetch(Response.json(ICE));
    const response = await call("/api/turn", { body: '{"ttl":999999}' }, TURN_ENV);
    expect(response.status).toBe(200);
    const body = await response.text();
    expect(body).not.toContain("secret");
    expect(JSON.parse(body)).toEqual({
      iceServers: [
        { urls: ["stun:stun.cloudflare.com:3478"] },
        { urls: ["turn:turn.cloudflare.com:3478?transport=udp"], username: "u", credential: "c" },
        {
          urls: ["turns:turn.cloudflare.com:5349|443?transport=tcp"],
          username: "u",
          credential: "c",
        },
      ],
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://rtc.live.cloudflare.com/v1/turn/keys/key-id/credentials/generate-ice-servers",
      {
        method: "POST",
        headers: { Authorization: "Bearer secret", "Content-Type": "application/json" },
        body: JSON.stringify({ ttl: MINT_TTL_SECONDS }),
      },
    );
  });

  it("maps upstream failures to 502", async () => {
    mockFetch(new Error("offline"));
    expect(await errorCode(await call("/api/turn", {}, TURN_ENV))).toBe("upstream_unavailable");
    mockFetch(new Response("", { status: 401 }));
    expect(await errorCode(await call("/api/turn", {}, TURN_ENV))).toBe("upstream_error");
    mockFetch(Response.json({ nope: true }));
    expect(await errorCode(await call("/api/turn", {}, TURN_ENV))).toBe("upstream_invalid");
  });

  it("compares ports exactly when dropping port 53", () => {
    expect(isPort53IceUrl("turn:h:53?transport=udp")).toBe(true);
    expect(isPort53IceUrl("turns:h:5349|53?transport=tcp")).toBe(true);
    expect(isPort53IceUrl("turns:h:5349|443")).toBe(false);
    expect(dropPort53([{ urls: "stun:h:53" }])).toEqual([]);
  });
});

describe("tunnel route", () => {
  const PAIR = "b".repeat(64);
  const UPGRADE = { method: "GET", headers: { Upgrade: "websocket" } };

  function tunnelEnv(overrides: Partial<EdgeEnv> = {}) {
    const idFromName = vi.fn((name: string) => name);
    const fetch = vi.fn(async () => new Response("forwarded"));
    const limit = vi.fn(async () => ({ success: true }));
    const env: EdgeEnv = {
      ...BASE_ENV,
      TUNNEL_PAIR: { idFromName, get: () => ({ fetch }) },
      BULK_RATE_LIMITER: { limit },
      ...overrides,
    };
    return { env, idFromName, fetch, limit };
  }

  it("rejects pair IDs that are not 64 lowercase hex characters", async () => {
    const { env, fetch } = tunnelEnv();
    for (const id of ["a".repeat(63), "a".repeat(65), "A".repeat(64), "g".repeat(64)]) {
      expect((await call(`/api/tunnel/${id}`, UPGRADE, env)).status).toBe(404);
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it("rejects non-GET and non-upgrade requests before reaching the object", async () => {
    const { env, fetch } = tunnelEnv();
    expect((await call(`/api/tunnel/${PAIR}`, { ...UPGRADE, method: "POST" }, env)).status).toBe(
      405,
    );
    expect((await call(`/api/tunnel/${PAIR}`, { method: "GET" }, env)).status).toBe(426);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("requires an allowlisted Origin, and a missing Origin is refused too", async () => {
    const { env, fetch } = tunnelEnv();
    const response = await call(
      `/api/tunnel/${PAIR}`,
      { ...UPGRADE, origin: "https://evil.example" },
      env,
    );
    expect(response.status).toBe(403);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
    expect((await call(`/api/tunnel/${PAIR}`, { ...UPGRADE, origin: null }, env)).status).toBe(403);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("rate limits per IP with the tunnel key and forwards the rest to the pair object", async () => {
    const { env, idFromName, fetch, limit } = tunnelEnv();
    expect(await (await call(`/api/tunnel/${PAIR}`, UPGRADE, env)).text()).toBe("forwarded");
    expect(idFromName).toHaveBeenCalledWith(PAIR);
    expect(limit).toHaveBeenCalledWith({ key: "tunnel:203.0.113.7" });

    limit.mockResolvedValueOnce({ success: false });
    const limited = await call(`/api/tunnel/${PAIR}`, UPGRADE, env);
    expect(limited.status).toBe(429);
    expect(limited.headers.get("Retry-After")).toBe("60");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("returns 503 when the Durable Object binding is missing", async () => {
    const { env } = tunnelEnv({ TUNNEL_PAIR: undefined });
    const response = await call(`/api/tunnel/${PAIR}`, UPGRADE, env);
    expect(response.status).toBe(503);
    expect(await errorCode(response)).toBe("unavailable");
  });
});
