import { createHash } from "node:crypto";
import { vi } from "vitest";

/**
 * WebCrypto hashes on another thread, so a test that waits a fixed number of
 * turns (or runs on a fake clock) can get ahead of state hashing on a busy
 * machine. Resolve the same SHA-256 on a microtask: real hashes, fixed order.
 */
export function useMicrotaskHashing(): void {
  vi.spyOn(crypto.subtle, "digest").mockImplementation(async (_algorithm, data) => {
    const bytes = createHash("sha256")
      .update(new Uint8Array(data as ArrayBuffer))
      .digest();
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  });
}

/** Timers, Date.now() and performance.now() run on vitest's fake clock. */
export function useSimulatedTime(): void {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date", "performance"],
  });
  useMicrotaskHashing();
}

export function useRealTime(): void {
  vi.useRealTimers();
  vi.restoreAllMocks();
}
