import { fileURLToPath } from "node:url";

/** A tool at the version package-lock.json pins. `npx` in a subfolder could fetch another. */
export const localBin = (name) =>
  fileURLToPath(new URL(`../node_modules/.bin/${name}`, import.meta.url));

export const cloudflareEnv = { ...process.env, CF_SEND_TELEMETRY: "false" };
