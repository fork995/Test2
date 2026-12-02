import { API, ApiError } from "./api";

export interface TreatmentSheetPayload {
  id: string;
  start: string;
  end: string;
  locked: false;
  creationDate: string;
}

export interface TreatmentSheetApi {
  create(card: string, body: TreatmentSheetPayload, signal: AbortSignal): Promise<void>;
  lock(card: string, sheet: string, signal: AbortSignal): Promise<void>;
  remove(card: string, sheet: string, signal: AbortSignal): Promise<void>;
  close(): void;
}

const valid = (value: string) =>
  /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(value);

export function createTreatmentSheetApi(
  initialToken: string,
  fetchImpl: typeof fetch = fetch,
  onUnauthorized: () => void = () => {},
  timeoutMs = 30000,
): TreatmentSheetApi {
  let token = initialToken,
    closed = false;
  initialToken = "";
  const running = new Set<AbortController>();
  function close() {
    closed = true;
    token = "";
    running.forEach((controller) => controller.abort());
    running.clear();
  }
  async function send(
    card: string,
    suffix: string,
    method: "POST" | "PATCH" | "DELETE",
    signal: AbortSignal,
    payload?: unknown,
  ) {
    const sheet = suffix.split("/").filter(Boolean)[0];
    if (!valid(card) || (sheet && !valid(sheet)))
      throw new ApiError("InvalidResponse");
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
        `${API}/medical-records/${encodeURIComponent(card)}/treatment-sheets${suffix ? `/${suffix}` : ""}`,
        {
          method,
          mode: "cors",
          credentials: "omit",
          cache: "no-store",
          redirect: "error",
          referrerPolicy: "no-referrer",
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/json",
            ...(payload === undefined
              ? {}
              : { "Content-Type": "application/json" }),
          },
          ...(payload === undefined
            ? {}
            : { body: JSON.stringify(payload) }),
          signal: controller.signal,
        },
      );
      if (response.status === 401) {
        close();
        onUnauthorized();
        throw new ApiError("Unauthorized", 401);
      }
      if (response.status === 403) throw new ApiError("Forbidden", 403);
      if (response.status < 200 || response.status >= 300)
        throw new ApiError("Http", response.status);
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
  return {
    create: (card, body, signal) => send(card, "", "POST", signal, body),
    lock: (card, sheet, signal) =>
      send(card, `${encodeURIComponent(sheet)}/locked`, "PATCH", signal),
    remove: (card, sheet, signal) =>
      send(card, encodeURIComponent(sheet), "DELETE", signal),
    close,
  };
}
