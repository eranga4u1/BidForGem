import { expect, it } from "vitest";
import { createInMemoryRateLimiter } from "./rate-limit.js";

it("keeps active buckets during cleanup and lets expired buckets start over", () => {
  let now = 0;
  const limiter = createInMemoryRateLimiter(() => now);

  expect(limiter.hit("expired", 1, 30_000)).toBe(true);
  now = 59_999;
  expect(limiter.hit("active", 1, 30_000)).toBe(true);
  now = 60_000;
  expect(limiter.hit("expired", 1, 30_000)).toBe(true);
  expect(limiter.hit("active", 1, 30_000)).toBe(false);
  limiter.reset?.("active");
  expect(limiter.hit("active", 1, 30_000)).toBe(true);
});
