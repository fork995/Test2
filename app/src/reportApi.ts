import { API, ApiError, safeError } from "./api";
import { instant, obj, text } from "./model";

export interface InfusionVolumeReport {
  total: number;
  units: "мл";
  start: number;
  end: number;
  creationDate: number;
}

export interface InfusionReportApi {
  infusionVolume(
    card: string,
    start: string,
    end: string,
    signal: AbortSignal,
  ): Promise<InfusionVolumeReport>;
  close(): void;
}

export function reportError(error: unknown) {
  return error instanceof ApiError
    ? safeError(error)
    : "Не удалось сформировать отчёт ООИТ.";
}

export function createInfusionReportApi(
  initialToken: string,
  fetchImpl: typeof fetch = fetch,
  onUnauthorized: () => void = () => {},
  timeoutMs = 30000,
): InfusionReportApi {
  let token = initialToken,
    closed = false;
  initialToken = "";
  const running = new Set<AbortController>(),
    valid = (value: string) =>
      /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(value);
  function close() {
    closed = true;
    token = "";
    running.forEach((controller) => controller.abort());
    running.clear();
  }
  async function infusionVolume(
    card: string,
    start: string,
    end: string,
    signal: AbortSignal,
  ) {
    if (!valid(card)) throw new ApiError("InvalidResponse");
    if (closed || !token || signal.aborted) throw new ApiError("Cancelled");
    const controller = new AbortController(),
      abort = () => controller.abort();
    running.add(controller);
    signal.addEventListener("abort", abort, { once: true });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    try {
      const response = await fetchImpl(
        `${API}/medical-records/${encodeURIComponent(card)}/reports/infusion-volume`,
        {
          method: "POST",
          mode: "cors",
          credentials: "omit",
          cache: "no-store",
          redirect: "error",
          referrerPolicy: "no-referrer",
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/json",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ start, end }),
          signal: controller.signal,
        },
      );
      if (response.status === 401) {
        close();
        onUnauthorized();
        throw new ApiError("Unauthorized", 401);
      }
      if (response.status === 403) throw new ApiError("Forbidden", 403);
      if (response.status !== 200)
        throw new ApiError("Http", response.status);
      let raw: unknown;
      try {
        raw = await response.json();
      } catch {
        throw new ApiError("InvalidResponse", 200);
      }
      const value = obj(raw),
        total = obj(value.total),
        range = obj(value.range),
        amount = Number(total.value),
        reportStart = instant(range.start),
        reportEnd = instant(range.end),
        creationDate = instant(value.creationDate);
      if (
        !Number.isFinite(amount) ||
        amount < 0 ||
        text(total.units) !== "MILLILITRE" ||
        reportStart === null ||
        reportEnd === null ||
        reportEnd <= reportStart ||
        creationDate === null
      )
        throw new ApiError("InvalidResponse", 200);
      return {
        total: amount,
        units: "мл" as const,
        start: reportStart,
        end: reportEnd,
        creationDate,
      };
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError(
        timedOut
          ? "Timeout"
          : controller.signal.aborted
            ? "Cancelled"
            : error instanceof TypeError
              ? "NetworkOrCors"
              : "Unexpected",
      );
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      running.delete(controller);
    }
  }
  return { infusionVolume, close };
}
