/**
 * Create external-game rooms whose upstream endpoints lack CORS support. Only the
 * fixed endpoints below are reachable; never act as an open proxy.
 *
 * Request: { endpoint, body?, urlId? }. Return upstream JSON, or the final
 * redirect URL as { url } for netgames.io.
 */
import { BodyTooLargeError, json, jsonError, readBodyText } from "./http";

interface RelayEndpoint {
  url: string;
  /** GET endpoints are followed through redirects and answer { url }. */
  method: "POST" | "GET";
  /** The games the endpoint serves, when the request's `body.game` picks one. */
  games?: ReadonlySet<string>;
  /** The JSON sent upstream; nothing else from the request is forwarded. */
  body?: (game: string) => unknown;
}

const randomToken = () => crypto.randomUUID().replaceAll("-", "").slice(0, 16);

const RELAY_ENDPOINTS = {
  "netgamesio-new": { url: "https://netgames.io/games/{urlId}/new", method: "GET" },
  "ooc-rocketcrab": {
    url: "https://outofcontext.party/api/v1/rocketcrab",
    method: "POST",
    games: new Set(["story", "redacted", "recipe"]),
    body: (game) => ({ game, version: 1 }),
  },
  "jklm-room": {
    url: "https://jklm.fun/api/startRoom",
    method: "POST",
    games: new Set(["bombparty", "popsauce"]),
    body: (gameId) => ({
      name: "Rocketcrab",
      isPublic: false,
      gameId,
      creatorUserToken: randomToken(),
    }),
  },
  "doodleguesser-room": {
    url: "https://doodleguesser.com/api/room",
    method: "POST",
    body: () => ({ visibility: "private", totalRounds: 3, wordChoiceCount: 2, customWords: "" }),
  },
  "letterderby-room": {
    url: "https://letterderby.com/api/rooms",
    method: "POST",
    body: () => ({ playerId: crypto.randomUUID() }),
  },
  "songless-room": {
    url: "https://songless.info/api/party/rooms",
    method: "POST",
    body: () => ({ isPublic: false, chart: "US" }),
  },
} satisfies Record<string, RelayEndpoint>;

export type RelayEndpointKey = keyof typeof RELAY_ENDPOINTS;

const NETGAMES_ORIGIN = "https://netgames.io";
const NETGAMES_IDS = new Set([
  "avalon",
  "love-letter",
  "secret-sith",
  "codewords",
  "onu-werewolf",
  "enigma",
]);
const REQUEST_BYTES = 1024;
const RESPONSE_BYTES = 64 * 1024;
const TIMEOUT_MS = 5_000;

async function getNetgamesRoom(url: string, signal: AbortSignal): Promise<string> {
  for (let redirects = 0; redirects <= 3; redirects++) {
    const response = await fetch(url, { redirect: "manual", signal });
    void response.body?.cancel().catch(() => undefined);
    if (response.ok) return url;
    const location = response.headers.get("Location");
    if (![301, 302, 303, 307, 308].includes(response.status) || !location) break;
    const next = new URL(location, url);
    if (next.origin !== NETGAMES_ORIGIN || next.username || next.password) break;
    url = next.href;
  }
  throw new Error("Invalid room redirect");
}

export async function handleRelay(request: Request): Promise<Response> {
  let envelope: unknown;
  try {
    envelope = JSON.parse(await readBodyText(request.body, REQUEST_BYTES));
  } catch (error) {
    if (error instanceof BodyTooLargeError) {
      return jsonError(413, "too_large", "request too large");
    }
    return jsonError(400, "invalid_json", "invalid JSON body");
  }
  if (typeof envelope !== "object" || envelope === null || Array.isArray(envelope)) {
    return jsonError(400, "invalid_body", "body must be a JSON object");
  }
  const { endpoint, body, urlId } = envelope as Record<string, unknown>;
  const entry: RelayEndpoint | undefined =
    typeof endpoint === "string" && Object.hasOwn(RELAY_ENDPOINTS, endpoint)
      ? RELAY_ENDPOINTS[endpoint as RelayEndpointKey]
      : undefined;
  if (entry === undefined) {
    return jsonError(404, "unknown_endpoint", "unknown endpoint");
  }

  let url = entry.url;
  if (url.includes("{urlId}")) {
    if (typeof urlId !== "string" || !NETGAMES_IDS.has(urlId)) {
      return jsonError(400, "invalid_params", "invalid endpoint params");
    }
    url = url.replace("{urlId}", urlId);
  }

  const game = (body as { game?: unknown } | null | undefined)?.game;
  if (entry.games !== undefined && (typeof game !== "string" || !entry.games.has(game))) {
    return jsonError(400, "invalid_params", "invalid endpoint params");
  }

  try {
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    if (entry.method === "GET") return json(200, { url: await getNetgamesRoom(url, signal) });
    const upstream = await fetch(url, {
      method: "POST",
      // Workers reject "error"; a redirect comes back as a non-OK status instead.
      redirect: "manual",
      signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(entry.body?.(String(game)) ?? {}),
    });
    if (!upstream.ok) {
      console.error({ event: "relay_upstream_error", endpoint, status: upstream.status });
      void upstream.body?.cancel().catch(() => undefined);
      return jsonError(502, "upstream_error", `upstream HTTP ${upstream.status}`);
    }
    const text = await readBodyText(upstream.body, RESPONSE_BYTES);
    try {
      return json(200, JSON.parse(text));
    } catch {
      return json(200, { raw: text });
    }
  } catch (error) {
    console.error({ event: "relay_upstream_unavailable", endpoint, error: String(error) });
    return jsonError(502, "upstream_unavailable", "upstream endpoint is unavailable");
  }
}
