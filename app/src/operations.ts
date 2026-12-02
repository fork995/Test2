import { ApiError, safeError } from "./api";
import type { Branch, Patient, PatientEditable, Sheet } from "./model";
import { obj, text } from "./model";
import type { OperationsApi, TreatmentSheetPayload } from "./operationsApi";
import { newResultId } from "./resultWriter";
import type { Source } from "./source";
import { addDay, dayKey, formatTime, zonedStart } from "./time";
import type { Location } from "./transferApi";
import { SEVERITIES } from "./patientPresentation";

export type OperationProblem =
  | "Disabled"
  | "Busy"
  | "Conflict"
  | "Forbidden"
  | "Unavailable"
  | "UnknownContent"
  | "Unverified"
  | "Invalid";

export class OperationError extends Error {
  constructor(
    public readonly kind: OperationProblem,
    public readonly apiError?: ApiError,
  ) {
    super(kind);
    this.name = "OperationError";
  }
}

export function operationError(error: unknown): string {
  if (!(error instanceof OperationError)) return safeError(error);
  const message: Record<OperationProblem, string> = {
    Disabled: "Запись отключена в настройках.",
    Busy: "Дождитесь завершения предыдущего действия.",
    Conflict:
      "Данные изменились после открытия формы. Запись не выполнялась. Перечитайте актуальные данные и повторите решение.",
    Forbidden:
      "Сервер запретил действие. Значение в интерфейсе оставлено прежним; автоматический повтор не выполнялся.",
    Unavailable:
      "Действие больше недоступно для выбранной записи. Обновите данные.",
    UnknownContent:
      "Безопасность удаления листа не удалось подтвердить: содержимое листа неизвестно или в нём есть клинические данные. Удаление не выполнялось.",
    Unverified:
      "Сервер не подтвердил итог операции. Не повторяйте запись автоматически: обновите данные и проверьте состояние.",
    Invalid: "Проверьте значения формы.",
  };
  return error.apiError ? `${message[error.kind]} ${safeError(error.apiError)}` : message[error.kind];
}

export interface PatientEditDraft {
  name: string;
  number: string;
  years: string;
  months: string;
  days: string;
  weight: string;
  cage: string;
  gender: string;
  castrated: string;
  species: string;
  breed: string;
  diagnoses: string;
  allergies: string;
  email: string;
  hospital: string;
}

export interface InfusionReport {
  total: number;
  units: "мл";
  start: number;
  end: number;
  created: number;
}

export interface OperationsService {
  setEnabled(value: boolean): void;
  freshPatient(patient: Patient, signal?: AbortSignal): Promise<Patient>;
  updatePatient(
    patient: Patient,
    baseline: PatientEditable,
    draft: PatientEditDraft,
    signal?: AbortSignal,
  ): Promise<{ patient: Patient; patients: Patient[] }>;
  setSeverity(
    patient: Patient,
    previous: string,
    severity: string,
    signal?: AbortSignal,
  ): Promise<{ patient: Patient; patients: Patient[] }>;
  createSheet(patient: Patient, zone: string, signal?: AbortSignal): Promise<{ patient: Patient; patients: Patient[] }>;
  lockSheet(patient: Patient, sheet: Sheet, signal?: AbortSignal): Promise<{ patient: Patient; patients: Patient[] }>;
  deleteSheet(patient: Patient, sheet: Sheet, signal?: AbortSignal): Promise<{ patient: Patient; patients: Patient[] }>;
  report(patient: Patient, start: number, end: number, signal?: AbortSignal): Promise<InfusionReport>;
  setWorkShiftStart(branch: Branch, start: number, signal?: AbortSignal): Promise<Branch[]>;
  addDepartment(branch: Branch, name: string, signal?: AbortSignal): Promise<Branch[]>;
  close(): void;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const lines = (value: string) => value.split(/\n/).map((part) => part.trim()).filter(Boolean);
const shiftHour = (value: string) => {
  const match = /^(\d{1,2})(?::00(?::00)?)?$/.exec(value);
  return match && Number(match[1]) <= 23 ? Number(match[1]) : null;
};

function parseInteger(value: string, max: number) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0 || n > max) throw new OperationError("Invalid");
  return n;
}

export function editDraft(patient: Patient): PatientEditDraft | null {
  const source = patient.editable;
  if (!source) return null;
  return {
    name: source.name,
    number: source.card.number ?? "",
    years: String(source.age.years),
    months: String(source.age.months),
    days: String(source.age.days),
    weight: source.weightKg === null ? "" : String(source.weightKg),
    cage: source.cageNumber ?? "",
    gender: source.gender,
    castrated: source.castrated ? "yes" : "no",
    species: source.species,
    breed: source.breed,
    diagnoses: source.card.diagnoses.join("\n"),
    allergies: source.card.allergies ?? "",
    email: source.owner.email ?? "",
    hospital: source.card.hospital,
  };
}

function editedPatient(fresh: PatientEditable, draft: PatientEditDraft): PatientEditable {
  if (
    !draft.name.trim() ||
    !draft.species.trim() ||
    !draft.breed.trim() ||
    !lines(draft.diagnoses).length ||
    !["MALE", "FEMALE"].includes(draft.gender) ||
    !["yes", "no"].includes(draft.castrated) ||
    !["DAY", "ROUND_THE_CLOCK"].includes(draft.hospital)
  ) throw new OperationError("Invalid");
  const weight = Number(draft.weight.replace(",", "."));
  if (!Number.isFinite(weight) || weight < 0.01 || weight > 999.99)
    throw new OperationError("Invalid");
  if (draft.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.email.trim()))
    throw new OperationError("Invalid");
  return {
    ...fresh,
    name: draft.name.trim(),
    gender: draft.gender,
    weightKg: weight,
    age: {
      years: parseInteger(draft.years, 99),
      months: parseInteger(draft.months, 11),
      days: parseInteger(draft.days, 30),
    },
    species: draft.species.trim(),
    breed: draft.breed.trim(),
    castrated: draft.castrated === "yes",
    cageNumber: draft.cage.trim() || null,
    owner: { ...fresh.owner, email: draft.email.trim() || null },
    card: {
      ...fresh.card,
      number: draft.number.trim() || null,
      hospital: draft.hospital,
      diagnoses: lines(draft.diagnoses),
      allergies: draft.allergies.trim() || null,
    },
  };
}

function editProjection(value: PatientEditable) {
  return {
    name: value.name,
    gender: value.gender,
    weightKg: value.weightKg,
    age: value.age,
    species: value.species,
    breed: value.breed,
    castrated: value.castrated,
    cageNumber: value.cageNumber,
    email: value.owner.email,
    number: value.card.number,
    hospital: value.card.hospital,
    diagnoses: value.card.diagnoses,
    allergies: value.card.allergies,
  };
}

export function createOperationsService(
  reader: Source,
  api: OperationsApi,
  context: (cardId: string) => [string, string] | undefined,
): OperationsService {
  let enabled = false,
    closed = false,
    running: AbortController | null = null;
  async function operation<T>(
    write: boolean,
    work: (signal: AbortSignal) => Promise<T>,
    external?: AbortSignal,
  ): Promise<T> {
    if (closed || (write && !enabled)) throw new OperationError("Disabled");
    if (running) throw new OperationError("Busy");
    const controller = new AbortController(),
      abort = () => controller.abort();
    running = controller;
    external?.addEventListener("abort", abort, { once: true });
    if (external?.aborted) controller.abort();
    try {
      return await work(controller.signal);
    } catch (error) {
      if (error instanceof OperationError) throw error;
      if (error instanceof ApiError && error.kind === "Forbidden")
        throw new OperationError("Forbidden", error);
      if (error instanceof ApiError && error.status === 409)
        throw new OperationError("Conflict", error);
      if (error instanceof ApiError && [400, 422].includes(error.status ?? 0))
        throw new OperationError("Invalid", error);
      throw new OperationError("Unverified", error instanceof ApiError ? error : undefined);
    } finally {
      external?.removeEventListener("abort", abort);
      if (running === controller) running = null;
    }
  }
  const locate = (patient: Patient): Location => {
    const value = context(patient.cardId);
    if (!value) throw new OperationError("Unavailable");
    return { branchId: value[0], departmentId: value[1] };
  };
  async function patientList(patient: Patient, signal: AbortSignal) {
    const location = locate(patient);
    const patients = await reader.patients(location.branchId, location.departmentId, signal, true);
    const matches = patients.filter((item) => item.id === patient.id && item.cardId === patient.cardId);
    if (matches.length !== 1) throw new OperationError("Conflict");
    return { patient: matches[0], patients, location };
  }
  const freshPatient = (patient: Patient, signal?: AbortSignal) =>
    operation(false, async (own) => (await patientList(patient, own)).patient, signal);
  return {
    setEnabled(value) {
      enabled = value && !closed;
    },
    freshPatient,
    updatePatient(patient, baseline, draft, signal) {
      return operation(true, async (own) => {
        const before = await patientList(patient, own);
        if (!before.patient.editable || !same(before.patient.editable, baseline))
          throw new OperationError("Conflict");
        const payload = editedPatient(before.patient.editable, draft);
        await api.updatePatient(before.location, patient.id, payload, own);
        const after = await patientList(patient, own);
        if (!after.patient.editable || !same(editProjection(after.patient.editable), editProjection(payload)))
          throw new OperationError("Unverified");
        return { patient: after.patient, patients: after.patients };
      }, signal);
    },
    setSeverity(patient, previous, severity, signal) {
      return operation(true, async (own) => {
        if (!Object.hasOwn(SEVERITIES, severity) || severity === previous)
          throw new OperationError("Invalid");
        const before = await patientList(patient, own);
        if (before.patient.severity !== previous) throw new OperationError("Conflict");
        await api.setSeverity(before.location.branchId, patient.id, severity, own);
        const after = await patientList(patient, own);
        if (after.patient.severity !== severity) throw new OperationError("Unverified");
        return { patient: after.patient, patients: after.patients };
      }, signal);
    },
    createSheet(patient, zone, signal) {
      return operation(true, async (own) => {
        const before = await patientList(patient, own),
          sheets = before.patient.sheets;
        if (!sheets.length || sheets.some((sheet) => sheet.source !== "direct"))
          throw new OperationError("Unavailable");
        const last = sheets.at(-1)!;
        const start = zonedStart(addDay(dayKey(last.start, zone), 1), formatTime(last.start, zone), zone),
          end = zonedStart(addDay(dayKey(last.end, zone), 1), formatTime(last.end, zone), zone);
        if (start === null || end === null || end <= start || sheets.some((sheet) => start < sheet.end && end > sheet.start))
          throw new OperationError("Conflict");
        const payload: TreatmentSheetPayload = {
          id: newResultId(),
          start: new Date(start).toISOString(),
          end: new Date(end).toISOString(),
          locked: false,
          creationDate: new Date().toISOString(),
        };
        await api.addSheet(patient.cardId, payload, own);
        const after = await patientList(patient, own),
          created = after.patient.sheets.filter((sheet) => sheet.id === payload.id);
        if (created.length !== 1 || created[0].start !== start || created[0].end !== end || created[0].locked !== false)
          throw new OperationError("Unverified");
        return { patient: after.patient, patients: after.patients };
      }, signal);
    },
    lockSheet(patient, sheet, signal) {
      return operation(true, async (own) => {
        const before = await patientList(patient, own),
          index = before.patient.sheets.findIndex((item) => item.id === sheet.id),
          fresh = before.patient.sheets[index];
        if (!fresh || !same(fresh, sheet)) throw new OperationError("Conflict");
        if (fresh.source !== "direct" || fresh.locked !== false || (index > 0 && before.patient.sheets[index - 1].locked !== true))
          throw new OperationError("Unavailable");
        await api.lockSheet(patient.cardId, sheet.id, own);
        const after = await patientList(patient, own),
          locked = after.patient.sheets.find((item) => item.id === sheet.id);
        if (locked?.locked !== true) throw new OperationError("Unverified");
        return { patient: after.patient, patients: after.patients };
      }, signal);
    },
    deleteSheet(patient, sheet, signal) {
      return operation(true, async (own) => {
        const before = await patientList(patient, own),
          fresh = before.patient.sheets.find((item) => item.id === sheet.id);
        if (!fresh || !same(fresh, sheet)) throw new OperationError("Conflict");
        if (before.patient.sheets.at(-1)?.id !== sheet.id || fresh.source !== "direct" || fresh.locked !== false || before.patient.sheets.length < 2)
          throw new OperationError("Unavailable");
        const chains = await reader.chains(patient.cardId, own, true);
        const contentKnown = chains.every((chain) => chain.elements.every((revision) => {
          if (revision.start === null) return false;
          const revisionEnd = revision.end ?? Number.POSITIVE_INFINITY;
          const overlaps = revision.start < fresh.end && revisionEnd > fresh.start;
          const hasResult = revision.results.some((result) => result.at === null || (result.at >= fresh.start && result.at < fresh.end));
          return !overlaps && !hasResult;
        }));
        if (!contentKnown) throw new OperationError("UnknownContent");
        await api.deleteSheet(patient.cardId, sheet.id, own);
        const after = await patientList(patient, own);
        if (after.patient.sheets.some((item) => item.id === sheet.id)) throw new OperationError("Unverified");
        return { patient: after.patient, patients: after.patients };
      }, signal);
    },
    report(patient, start, end, signal) {
      return operation(false, async (own) => {
        if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end)
          throw new OperationError("Invalid");
        const fresh = await patientList(patient, own);
        if (fresh.patient.cardId !== patient.cardId) throw new OperationError("Conflict");
        const raw = obj(await api.infusionReport(patient.cardId, {
          start: new Date(start).toISOString(),
          end: new Date(end).toISOString(),
        }, own));
        const total = obj(raw.total), range = obj(raw.range),
          value = Number(total.value),
          actualStart = Date.parse(text(range.start)),
          actualEnd = Date.parse(text(range.end)),
          created = Date.parse(text(raw.creationDate));
        if (!Number.isFinite(value) || value < 0 || text(total.units) !== "MILLILITRE" || ![actualStart, actualEnd, created].every(Number.isFinite) || actualStart >= actualEnd)
          throw new OperationError("Unverified");
        return { total: value, units: "мл", start: actualStart, end: actualEnd, created };
      }, signal);
    },
    setWorkShiftStart(branch, start, signal) {
      return operation(true, async (own) => {
        if (!Number.isInteger(start) || start < 0 || start > 23) throw new OperationError("Invalid");
        const before = await reader.branches(own), current = before.find((item) => item.id === branch.id);
        if (!current || !same(current, branch)) throw new OperationError("Conflict");
        await api.setWorkShiftStart(branch.id, start, own);
        const after = await reader.branches(own), changed = after.find((item) => item.id === branch.id);
        if (!changed || shiftHour(changed.workShiftStart) !== start) throw new OperationError("Unverified");
        return after;
      }, signal);
    },
    addDepartment(branch, name, signal) {
      return operation(true, async (own) => {
        const clean = name.trim();
        if (!clean || clean.length > 256) throw new OperationError("Invalid");
        const before = await reader.branches(own), current = before.find((item) => item.id === branch.id);
        if (!current || !same(current, branch)) throw new OperationError("Conflict");
        const department = { id: newResultId(), name: clean, creationDate: new Date().toISOString() };
        await api.addDepartment(branch.id, department, own);
        const after = await reader.branches(own), changed = after.find((item) => item.id === branch.id),
          matches = changed?.departments.filter((item) => item.id === department.id && item.name === clean) ?? [];
        if (matches.length !== 1) throw new OperationError("Unverified");
        return after;
      }, signal);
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
