import { API, ApiError } from "./api";
import type { PatientEditable } from "./model";
import type { Location } from "./transferApi";

export interface TreatmentSheetPayload {
  id: string;
  start: string;
  end: string;
  locked: boolean;
  creationDate: string;
}

export interface InfusionReportDto {
  total: { value: unknown; units: unknown };
  range: { start: unknown; end: unknown };
  creationDate: unknown;
}

export interface OperationsApi {
  updatePatient(
    location: Location,
    patientId: string,
    body: PatientEditable,
    signal: AbortSignal,
  ): Promise<void>;
  setSeverity(
    branchId: string,
    patientId: string,
    severity: string,
    signal: AbortSignal,
  ): Promise<void>;
  addSheet(cardId: string, sheet: TreatmentSheetPayload, signal: AbortSignal): Promise<void>;
  lockSheet(cardId: string, sheetId: string, signal: AbortSignal): Promise<void>;
  deleteSheet(cardId: string, sheetId: string, signal: AbortSignal): Promise<void>;
  infusionReport(
    cardId: string,
    range: { start: string; end: string },
    signal: AbortSignal,
  ): Promise<InfusionReportDto>;
  setWorkShiftStart(branchId: string, start: number, signal: AbortSignal): Promise<void>;
  addDepartment(
    branchId: string,
    department: { id: string; name: string; creationDate: string },
    signal: AbortSignal,
  ): Promise<void>;
  close(): void;
}

const valid = (id: string) => /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(id);

export function createOperationsApi(
  initialToken: string,
  fetchImpl: typeof fetch = fetch,
  onUnauthorized: () => void = () => {},
  timeoutMs = 30000,
): OperationsApi {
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
  const id = (value: string) => {
    if (!valid(value)) throw new ApiError("InvalidResponse");
    return encodeURIComponent(value);
  };
  async function send(
    path: string,
    method: "POST" | "PUT" | "PATCH" | "DELETE",
    signal: AbortSignal,
    payload?: unknown,
    json = false,
  ): Promise<unknown> {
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
      const response = await fetchImpl(API + path, {
        method,
        mode: "cors",
        credentials: "omit",
        cache: "no-store",
        redirect: "error",
        referrerPolicy: "no-referrer",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
          ...(payload === undefined ? {} : { "Content-Type": "application/json" }),
        },
        ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
        signal: controller.signal,
      });
      if (response.status === 401) {
        close();
        onUnauthorized();
        throw new ApiError("Unauthorized", 401);
      }
      if (response.status === 403) throw new ApiError("Forbidden", 403);
      if (response.status < 200 || response.status >= 300)
        throw new ApiError("Http", response.status);
      if (!json) return undefined;
      try {
        return await response.json();
      } catch {
        throw new ApiError("InvalidResponse", response.status);
      }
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
  const patientPath = (location: Location, patientId: string) =>
    `/branches/${id(location.branchId)}/departments/${id(location.departmentId)}/patients/${id(patientId)}`;
  const cardPath = (cardId: string) => `/medical-records/${id(cardId)}`;
  return {
    updatePatient: (location, patientId, body, signal) =>
      send(patientPath(location, patientId), "PUT", signal, body).then(() => undefined),
    setSeverity: (branchId, patientId, severity, signal) =>
      send(
        `/branches/${id(branchId)}/patients/${id(patientId)}/severity`,
        "PATCH",
        signal,
        { severity },
      ).then(() => undefined),
    addSheet: (cardId, sheet, signal) =>
      send(`${cardPath(cardId)}/treatment-sheets`, "POST", signal, sheet).then(() => undefined),
    lockSheet: (cardId, sheetId, signal) =>
      send(`${cardPath(cardId)}/treatment-sheets/${id(sheetId)}/locked`, "PATCH", signal).then(() => undefined),
    deleteSheet: (cardId, sheetId, signal) =>
      send(`${cardPath(cardId)}/treatment-sheets/${id(sheetId)}`, "DELETE", signal).then(() => undefined),
    infusionReport: (cardId, range, signal) =>
      send(`${cardPath(cardId)}/reports/infusion-volume`, "POST", signal, range, true) as Promise<InfusionReportDto>,
    setWorkShiftStart: (branchId, start, signal) =>
      send(`/branches/${id(branchId)}/work-shift-start`, "PATCH", signal, { start }).then(() => undefined),
    addDepartment: (branchId, department, signal) =>
      send(`/branches/${id(branchId)}/departments`, "POST", signal, department).then(() => undefined),
    close,
  };
}
