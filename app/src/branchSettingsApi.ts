import { API, ApiError } from "./api";

export interface NewDepartmentPayload {
  id: string;
  name: string;
  creationDate: string;
}

export interface BranchSettingsApi {
  setWorkShiftStart(
    branch: string,
    start: number,
    signal: AbortSignal,
  ): Promise<void>;
  addDepartment(
    branch: string,
    department: NewDepartmentPayload,
    signal: AbortSignal,
  ): Promise<void>;
  close(): void;
}

export function createBranchSettingsApi(
  initialToken: string,
  fetchImpl: typeof fetch = fetch,
  onUnauthorized: () => void = () => {},
  timeoutMs = 30000,
): BranchSettingsApi {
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
  async function send(
    branch: string,
    suffix: string,
    method: "PATCH" | "POST",
    payload: unknown,
    signal: AbortSignal,
  ) {
    if (!valid(branch)) throw new ApiError("InvalidResponse");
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
        `${API}/branches/${encodeURIComponent(branch)}/${suffix}`,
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
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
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
    setWorkShiftStart: (branch, start, signal) =>
      send(branch, "work-shift-start", "PATCH", { start }, signal),
    addDepartment: (branch, department, signal) =>
      send(branch, "departments", "POST", department, signal),
    close,
  };
}
