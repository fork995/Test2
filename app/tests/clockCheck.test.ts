import { expect, it, vi } from "vitest";
import { checkClockOnce, CLOCK_THRESHOLD_MINUTES } from "../src/clockCheck";

it("caches one nonblocking clock request per session key", async () => {
  const key = {}, now = Date.parse("2026-12-02T12:00:00.000Z");
  vi.spyOn(Date, "now").mockReturnValue(now);
  const fetcher = vi.fn(async () => new Response(JSON.stringify({ datetime: new Date(now).toISOString() }), { status: 200 }));
  expect((await checkClockOnce(key, fetcher)).status).toBe("ok");
  expect((await checkClockOnce(key, fetcher)).status).toBe("ok");
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it("warns above the confirmed threshold and treats network failure as unavailable", async () => {
  const now = Date.parse("2026-12-02T12:00:00.000Z");
  vi.spyOn(Date, "now").mockReturnValue(now);
  const skew = await checkClockOnce({}, async () => new Response(JSON.stringify({ datetime: new Date(now + (CLOCK_THRESHOLD_MINUTES + 1) * 60000).toISOString() }), { status: 200 }));
  expect(skew.status).toBe("skew");
  const unavailable = await checkClockOnce({}, async () => { throw new TypeError("offline"); });
  expect(unavailable.status).toBe("unavailable");
});
