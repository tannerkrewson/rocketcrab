// Localhost HTTP is a secure context, so WebCrypto works without TLS.
// Certificates from `npm run gen-certs` enable HTTPS for LAN phones.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));
const keyPath = path.resolve(here, "../.certs/localhost-key.pem");
const certPath = path.resolve(here, "../.certs/localhost-cert.pem");
const hasCerts = existsSync(keyPath) && existsSync(certPath);

export default defineConfig({
  server: {
    port: 2725,
    strictPort: true,
    proxy: {
      "/api": {
        target: hasCerts ? "https://127.0.0.1:2726" : "http://127.0.0.1:2726",
        secure: false,
        ws: true,
      },
    },
    host: true, // bind 0.0.0.0 so a physical phone on the LAN can reach it
    ...(hasCerts
      ? {
          https: {
            key: readFileSync(keyPath),
            cert: readFileSync(certPath),
          },
        }
      : {}),
  },
});
