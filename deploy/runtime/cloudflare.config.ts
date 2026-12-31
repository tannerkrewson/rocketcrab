// The game runtime, a separate site from the app on purpose (deploy/README.md).
import { defineConfig } from "cf/config";

export default defineConfig({
  accountId: "f82d64d09da6cb5a0afa0120033a7e13",
  worker: {
    name: "rocketcrab-runtime",
    compatibilityDate: "2026-08-01",
    workersDev: true,
    previewUrls: false,
    assets: { notFoundHandling: "404-page" },
  },
});
