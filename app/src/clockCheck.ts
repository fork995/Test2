export const CLOCK_SKEW_THRESHOLD_MS = 3 * 60 * 1000;
const CACHE_MS = 30 * 60 * 1000;

export type ClockCheck =
  | { status: "ok"; checkedAt: number; differenceMs: number }
  | {
      status: "skew";
      checkedAt: number;
      differenceMs: number;
      actual: number;
      device: number;
    }
  | { status: "unavailable"; checkedAt: number };

let running: Promise<ClockCheck> | null = null;
let last: ClockCheck | null = null;

function cached(): ClockCheck | null {
  return last && Date.now() - last.checkedAt < CACHE_MS ? last : null;
}

function remember(value: ClockCheck) {
  last = value;
  return value;
}

/** One non-blocking check per initialization/cache window, matching the audited source and threshold. */
export function checkSystemClock(
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 8000,
): Promise<ClockCheck> {
  const previous = cached();
  if (previous) return Promise.resolve(previous);
  if (running) return running;
  running = (async () => {
    const checkedAt = Date.now(),
      zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      path = zone.split("/").map(encodeURIComponent).join("/"),
      controller = new AbortController(),
      timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(
        `https://worldtimeapi.org/api/timezone/${path}`,
        {
          method: "GET",
          mode: "cors",
          credentials: "omit",
          cache: "no-store",
          redirect: "error",
          referrerPolicy: "no-referrer",
          headers: { Accept: "application/json" },
          signal: controller.signal,
        },
      );
      if (!response.ok) return remember({ status: "unavailable", checkedAt });
      const raw = (await response.json()) as { datetime?: unknown },
        actual =
          typeof raw.datetime === "string" ? Date.parse(raw.datetime) : NaN,
        device = Date.now();
      if (!Number.isFinite(actual))
        return remember({ status: "unavailable", checkedAt });
      const differenceMs = actual - device;
      return remember(
        Math.abs(differenceMs) > CLOCK_SKEW_THRESHOLD_MS
          ? { status: "skew", checkedAt, differenceMs, actual, device }
          : { status: "ok", checkedAt, differenceMs },
      );
    } catch {
      return remember({ status: "unavailable", checkedAt });
    } finally {
      clearTimeout(timer);
      running = null;
    }
  })();
  return running;
}
