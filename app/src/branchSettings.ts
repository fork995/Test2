import { ApiError, safeError } from "./api";
import type { Branch } from "./model";
import { newResultId } from "./resultWriter";
import type { Source } from "./source";
import type {
  BranchSettingsApi,
  NewDepartmentPayload,
} from "./branchSettingsApi";

export class BranchSettingsError extends Error {
  constructor(
    public kind: "Disabled" | "Busy" | "Conflict" | "Unverified" | "Validation",
    public apiError?: ApiError,
  ) {
    super(kind);
    this.name = "BranchSettingsError";
  }
}

export function branchSettingsError(error: unknown) {
  if (error instanceof ApiError) return safeError(error);
  if (!(error instanceof BranchSettingsError))
    return "Не удалось изменить настройки филиала.";
  return {
    Disabled: "Серверное редактирование настроек отключено.",
    Busy: "Дождитесь завершения предыдущего изменения настроек.",
    Conflict: "Настройки филиала изменились. Перечитайте их перед повтором.",
    Unverified:
      "Результат не подтверждён сервером. Не повторяйте действие до перечитывания настроек.",
    Validation: "Проверьте выбранное время или название отделения.",
  }[error.kind];
}

const fingerprint = (branch: Branch) =>
  JSON.stringify({
    id: branch.id,
    name: branch.name,
    workShiftStart: branch.workShiftStart,
    departments: branch.departments.map((department) => ({
      id: department.id,
      name: department.name,
    })),
  });

export interface BranchSettingsService {
  setEnabled(value: boolean): void;
  setWorkShift(
    branch: Branch,
    start: number,
  ): Promise<{ branches: Branch[]; branch: Branch }>;
  addDepartment(
    branch: Branch,
    name: string,
  ): Promise<{ branches: Branch[]; branch: Branch; departmentId: string }>;
  close(): void;
}

export function createBranchSettingsService(
  reader: Source,
  api: BranchSettingsApi,
): BranchSettingsService {
  let enabled = false,
    closed = false,
    running: AbortController | null = null;
  async function mutate<T>(
    task: (signal: AbortSignal, sent: () => void) => Promise<T>,
  ) {
    if (!enabled || closed) throw new BranchSettingsError("Disabled");
    if (running) throw new BranchSettingsError("Busy");
    const controller = new AbortController();
    running = controller;
    let sent = false;
    try {
      return await task(controller.signal, () => {
        if (!enabled || closed || controller.signal.aborted)
          throw new BranchSettingsError("Disabled");
        sent = true;
      });
    } catch (error) {
      if (
        sent &&
        !(error instanceof BranchSettingsError) &&
        !(error instanceof ApiError && error.status !== null)
      )
        throw new BranchSettingsError(
          "Unverified",
          error instanceof ApiError ? error : undefined,
        );
      throw error;
    } finally {
      if (running === controller) running = null;
    }
  }
  async function preflight(branch: Branch, signal: AbortSignal) {
    const branches = await reader.branches(signal),
      matches = branches.filter((value) => value.id === branch.id);
    if (
      matches.length !== 1 ||
      fingerprint(matches[0]) !== fingerprint(branch)
    )
      throw new BranchSettingsError("Conflict");
    return matches[0];
  }
  return {
    setEnabled(value) {
      enabled = value && !closed;
    },
    setWorkShift(branch, start) {
      return mutate(async (signal, sent) => {
        if (!Number.isInteger(start) || start < 0 || start > 23)
          throw new BranchSettingsError("Validation");
        await preflight(branch, signal);
        sent();
        await api.setWorkShiftStart(branch.id, start, signal);
        const branches = await reader.branches(signal),
          matches = branches.filter((value) => value.id === branch.id);
        if (
          matches.length !== 1 ||
          Number.parseInt(matches[0].workShiftStart, 10) !== start ||
          fingerprint({ ...matches[0], workShiftStart: branch.workShiftStart }) !==
            fingerprint(branch) ||
          signal.aborted ||
          closed
        )
          throw new BranchSettingsError("Unverified");
        return { branches, branch: matches[0] };
      });
    },
    addDepartment(branch, rawName) {
      return mutate(async (signal, sent) => {
        const name = rawName.trim();
        if (!name) throw new BranchSettingsError("Validation");
        const fresh = await preflight(branch, signal),
          now = Date.now(),
          payload: NewDepartmentPayload = {
            id: newResultId(now),
            name,
            creationDate: new Date(now).toISOString(),
          };
        if (fresh.departments.some((department) => department.id === payload.id))
          throw new BranchSettingsError("Conflict");
        sent();
        await api.addDepartment(branch.id, payload, signal);
        const branches = await reader.branches(signal),
          matches = branches.filter((value) => value.id === branch.id),
          department = matches[0]?.departments.filter(
            (value) => value.id === payload.id && value.name === payload.name,
          );
        if (
          matches.length !== 1 ||
          department?.length !== 1 ||
          fingerprint({
            ...matches[0],
            departments: matches[0].departments.filter(
              (value) => value.id !== payload.id,
            ),
          }) !== fingerprint(fresh) ||
          signal.aborted ||
          closed
        )
          throw new BranchSettingsError("Unverified");
        return {
          branches,
          branch: matches[0],
          departmentId: payload.id,
        };
      });
    },
    close() {
      closed = true;
      enabled = false;
      running?.abort();
      running = null;
      api.close();
    },
  };
}
