// The app and party API on rocketcrab.com. Secrets are set on the Worker (deploy/README.md) and kept by deploys.
import { bindings, defineConfig, exports } from "cf/config";
import * as entrypoint from "./worker.ts" with { type: "cf-worker" };

const NAME = "rocketcrab";
/** `npm run dev:api`, over HTTPS, and with throwaway storage. Any other mode gets the production settings. */
const LOCAL_MODES = ["development", "https", "test"];

export default defineConfig(({ mode = "production" }) => {
  const local = LOCAL_MODES.includes(mode);
  return {
    accountId: "f82d64d09da6cb5a0afa0120033a7e13",
    worker: {
      name: NAME,
      entrypoint,
      compatibilityDate: "2026-08-01",
      workersDev: false,
      previewUrls: false,
      domains: ["rocketcrab.com"],
      assets: {
        notFoundHandling: "single-page-application",
        runWorkerFirst: ["/api", "/api/*"],
      },
      observability: { enabled: true, logs: { invocationLogs: false } },
      // Live data: a class left out here, or given another storage type, can lose it.
      exports: {
        SignalHub: exports.durableObject({ storage: "sqlite" }),
        TunnelPair: exports.durableObject({ storage: "sqlite" }),
        PartyCode: exports.durableObject({ storage: "sqlite" }),
      },
      env: {
        TURNSTILE_REQUIRED: bindings.text(local ? "false" : "true"),
        ...(local && { CODE_HMAC_SECRET: bindings.text("local-dev-only") }),
        SIGNAL_HUB: bindings.durableObject({ worker: NAME, exportName: "SignalHub" }),
        TUNNEL_PAIR: bindings.durableObject({ worker: NAME, exportName: "TunnelPair" }),
        PARTY_CODE: bindings.durableObject({ worker: NAME, exportName: "PartyCode" }),
        // Per-client (IPv4 address or IPv6 /64), per-route limits. Counters are
        // approximate and per Cloudflare location: a backstop, not the abuse defence
        // (that is the same-origin check plus the per-socket budgets in signal.ts and
        // tunnel.ts).
        // Strict: /api/turn, /api/relay and /api/code/*. One TURN mint per player per
        // party; party-code lookups are guessable, so they stay strict too.
        RATE_LIMITER: bindings.rateLimit({ namespace: "1001", simple: { limit: 60, period: 60 } }),
        // Bulk: /api/signal and /api/tunnel. Sized for a big party behind one school or
        // carrier-NAT address where WebRTC is blocked: every player opens a tunnel to
        // each of up to nine direct neighbours.
        BULK_RATE_LIMITER: bindings.rateLimit({
          namespace: "1002",
          simple: { limit: 2000, period: 60 },
        }),
      },
    },
  };
});
