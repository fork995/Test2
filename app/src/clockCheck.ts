export const CLOCK_SOURCE = "https://worldtimeapi.org/api/timezone";
export const CLOCK_THRESHOLD_MINUTES = 3;

export type ClockCheck =
  | { status: "checking" }
  | { status: "ok"; differenceMs: number; checkedAt: number }
  | { status: "skew"; differenceMs: number; checkedAt: number; actual: number; device: number }
  | { status: "unavailable"; checkedAt: number };

const checks = new WeakMap<object, Promise<ClockCheck>>();

export function checkClockOnce(key: object, fetchImpl: typeof fetch = fetch): Promise<ClockCheck> {
  const existing = checks.get(key);
  if (existing) return existing;
  const promise = (async (): Promise<ClockCheck> => {
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 8000), started = Date.now();
    try {
      const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
      const zonePath = zone.split("/").map(encodeURIComponent).join("/");
      const response = await fetchImpl(`${CLOCK_SOURCE}/${zonePath}`, {
        method: "GET",
        mode: "cors",
        credentials: "omit",
        cache: "no-store",
        redirect: "error",
        referrerPolicy: "no-referrer",
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      if (!response.ok) return { status: "unavailable", checkedAt: Date.now() };
      const raw: unknown = await response.json(), value = raw && typeof raw === "object" ? (raw as Record<string, unknown>).datetime : null,
        actual = typeof value === "string" ? Date.parse(value) : NaN,
        finished = Date.now(), device = started + (finished - started) / 2,
        differenceMs = actual - device;
      if (!Number.isFinite(actual)) return { status: "unavailable", checkedAt: finished };
      return Math.abs(differenceMs) > CLOCK_THRESHOLD_MINUTES * 60000
        ? { status: "skew", differenceMs, checkedAt: finished, actual, device }
        : { status: "ok", differenceMs, checkedAt: finished };
    } catch {
      return { status: "unavailable", checkedAt: Date.now() };
    } finally {
      clearTimeout(timer);
    }
  })();
  checks.set(key, promise);
  return promise;
}
