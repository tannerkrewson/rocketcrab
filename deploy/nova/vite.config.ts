import { cloudflare } from "@cloudflare/vite-plugin";
import { readFileSync } from "node:fs";
import { defineConfig } from "vite";

/** Made by scripts/gen-certs.mjs. */
const cert = (name: string) =>
  readFileSync(new URL(`../../.certs/localhost-${name}.pem`, import.meta.url));

export default defineConfig(({ command, mode }) => ({
  root: import.meta.dirname,
  // Deploys the built app with the Worker. In development the app's own Vite server has it.
  publicDir: command === "build" ? "../../apps/nova/dist" : false,
  plugins: [cloudflare({ types: { generate: false }, persistState: mode !== "test" })],
  server: {
    host: "127.0.0.1",
    port: 2724,
    strictPort: true,
    https: mode === "https" ? { key: cert("key"), cert: cert("cert") } : undefined,
  },
}));
