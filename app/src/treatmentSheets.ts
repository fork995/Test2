import { ApiError, safeError } from "./api";
import type { Chain, Patient, Sheet } from "./model";
import { patientFingerprint } from "./patientEditing";
import { newResultId } from "./resultWriter";
import type { Source } from "./source";
import { addDay, dayKey, formatTime, zonedStart } from "./time";
import type {
  TreatmentSheetApi,
  TreatmentSheetPayload,
} from "./treatmentSheetApi";

export class TreatmentSheetError extends Error {
  constructor(
    public kind: "Disabled" | "Busy" | "Conflict" | "Unsafe" | "Unverified",
    public apiError?: ApiError,
  ) {
    super(kind);
    this.name = "TreatmentSheetError";
  }
}

export function treatmentSheetError(error: unknown): string {
  if (error instanceof ApiError) return safeError(error);
  if (!(error instanceof TreatmentSheetError))
    return "Не удалось изменить лист лечения.";
  return {
    Disabled: "Редактирование листов отключено.",
    Busy: "Дождитесь завершения предыдущего действия с листом.",
    Conflict:
      "Листы или карта изменились. Перечитайте карту перед повтором.",
    Unsafe:
      "Удаление запрещено: лист не последний, заблокирован либо содержит или может содержать назначения/результаты.",
    Unverified:
      "Результат записи не подтверждён сервером. Перечитайте карту и не повторяйте действие, пока состояние не станет ясным.",
  }[error.kind];
}

export function nextTreatmentSheet(
  patient: Patient,
  zone: string,
  now = Date.now(),
): TreatmentSheetPayload | null {
  const last = [...patient.sheets].sort((a, b) => a.start - b.start).at(-1);
  if (!last) return null;
  const move = (instant: number) =>
    zonedStart(
      addDay(dayKey(instant, zone), 1),
      formatTime(instant, zone),
      zone,
    );
  const start = move(last.start),
    end = move(last.end);
  if (start === null || end === null || end <= start || start < last.end)
    return null;
  return {
    id: newResultId(now),
    start: new Date(start).toISOString(),
    end: new Date(end).toISOString(),
    locked: false,
    creationDate: new Date(now).toISOString(),
  };
}

function exactSheet(sheet: Sheet, payload: TreatmentSheetPayload) {
  return (
    sheet.id === payload.id &&
    sheet.start === Date.parse(payload.start) &&
    sheet.end === Date.parse(payload.end) &&
    sheet.locked === false &&
    sheet.creationDate === payload.creationDate
  );
}

const sameSheet = (left: Sheet, right: Sheet) =>
  left.id === right.id &&
  left.start === right.start &&
  left.end === right.end &&
  left.locked === right.locked &&
  (left.creationDate ?? "") === (right.creationDate ?? "");

function hasClinicalContent(sheet: Sheet, chains: Chain[]) {
  for (const chain of chains) {
    if (!chain.elements.length) return true;
    for (const revision of chain.elements) {
      if (revision.start === null) return true;
      if (
        revision.start < sheet.end &&
        (revision.end === null || revision.end > sheet.start)
      )
        return true;
      for (const result of revision.results) {
        if (
          result.at === null ||
          (result.at >= sheet.start && result.at < sheet.end)
        )
          return true;
      }
    }
  }
  return false;
}

export interface TreatmentSheetService {
  setEnabled(value: boolean): void;
  create(
    patient: Patient,
    proposal: TreatmentSheetPayload,
  ): Promise<{ patients: Patient[]; patient: Patient }>;
  lock(
    patient: Patient,
    sheet: Sheet,
  ): Promise<{ patients: Patient[]; patient: Patient }>;
  remove(
    patient: Patient,
    sheet: Sheet,
  ): Promise<{ patients: Patient[]; patient: Patient }>;
  close(): void;
}

export function createTreatmentSheetService(
  reader: Source,
  api: TreatmentSheetApi,
  context: (card: string) => [string, string] | undefined,
): TreatmentSheetService {
  let enabled = false,
    closed = false,
    running: AbortController | null = null;
  async function mutate<T>(
    task: (signal: AbortSignal, sent: () => void) => Promise<T>,
  ): Promise<T> {
    if (!enabled || closed) throw new TreatmentSheetError("Disabled");
    if (running) throw new TreatmentSheetError("Busy");
    const controller = new AbortController();
    running = controller;
    let sent = false;
    try {
      return await task(controller.signal, () => {
        if (!enabled || closed || controller.signal.aborted)
          throw new TreatmentSheetError("Disabled");
        sent = true;
      });
    } catch (error) {
      if (
        sent &&
        !(error instanceof TreatmentSheetError) &&
        !(error instanceof ApiError && error.status !== null)
      )
        throw new TreatmentSheetError(
          "Unverified",
          error instanceof ApiError ? error : undefined,
        );
      throw error;
    } finally {
      if (running === controller) running = null;
    }
  }
  async function read(patient: Patient, signal: AbortSignal) {
    const location = context(patient.cardId);
    if (!location) throw new TreatmentSheetError("Conflict");
    const patients = await reader.patients(...location, signal, true),
      matches = patients.filter(
        (value) =>
          value.id === patient.id && value.cardId === patient.cardId,
      );
    if (matches.length !== 1)
      throw new TreatmentSheetError("Conflict");
    return { location, patients, patient: matches[0] };
  }
  return {
    setEnabled(value) {
      enabled = value && !closed;
    },
    create(patient, proposal) {
      return mutate(async (signal, sent) => {
        const fresh = await read(patient, signal);
        if (patientFingerprint(fresh.patient) !== patientFingerprint(patient))
          throw new TreatmentSheetError("Conflict");
        const sheets = [...fresh.patient.sheets].sort(
            (a, b) => a.start - b.start,
          ),
          start = Date.parse(proposal.start),
          end = Date.parse(proposal.end);
        if (
          !sheets.length ||
          !Number.isFinite(start) ||
          !Number.isFinite(end) ||
          end <= start ||
          sheets.some((sheet) => start < sheet.end && end > sheet.start) ||
          start < sheets.at(-1)!.end
        )
          throw new TreatmentSheetError("Conflict");
        sent();
        await api.create(patient.cardId, proposal, signal);
        const after = await read(patient, signal),
          matches = after.patient.sheets.filter((sheet) =>
            exactSheet(sheet, proposal),
          );
        if (
          matches.length !== 1 ||
          after.patient.sheets.length !== sheets.length + 1 ||
          !sheets.every((before) =>
            after.patient.sheets.some((value) => sameSheet(value, before)),
          ) ||
          signal.aborted ||
          closed
        )
          throw new TreatmentSheetError("Unverified");
        return after;
      });
    },
    lock(patient, sheet) {
      return mutate(async (signal, sent) => {
        const fresh = await read(patient, signal);
        if (patientFingerprint(fresh.patient) !== patientFingerprint(patient))
          throw new TreatmentSheetError("Conflict");
        const sheets = [...fresh.patient.sheets].sort(
            (a, b) => a.start - b.start,
          ),
          index = sheets.findIndex((value) => value.id === sheet.id),
          target = sheets[index];
        if (
          !target ||
          target.locked !== false ||
          (index > 0 && sheets[index - 1].locked !== true)
        )
          throw new TreatmentSheetError("Conflict");
        sent();
        await api.lock(patient.cardId, sheet.id, signal);
        const after = await read(patient, signal),
          confirmed = after.patient.sheets.find(
            (value) => value.id === sheet.id,
          );
        if (
          !confirmed ||
          !sameSheet(confirmed, { ...target, locked: true }) ||
          after.patient.sheets.length !== sheets.length ||
          !sheets
            .filter((value) => value.id !== sheet.id)
            .every((before) =>
              after.patient.sheets.some((value) => sameSheet(value, before)),
            ) ||
          signal.aborted ||
          closed
        )
          throw new TreatmentSheetError("Unverified");
        return after;
      });
    },
    remove(patient, sheet) {
      return mutate(async (signal, sent) => {
        const fresh = await read(patient, signal);
        if (patientFingerprint(fresh.patient) !== patientFingerprint(patient))
          throw new TreatmentSheetError("Conflict");
        const sheets = [...fresh.patient.sheets].sort(
            (a, b) => a.start - b.start,
          ),
          target = sheets.find((value) => value.id === sheet.id);
        if (
          !target ||
          sheets.length < 2 ||
          sheets.at(-1)?.id !== target.id ||
          target.locked !== false
        )
          throw new TreatmentSheetError("Unsafe");
        const chains = await reader.chains(patient.cardId, signal, true);
        if (hasClinicalContent(target, chains))
          throw new TreatmentSheetError("Unsafe");
        sent();
        await api.remove(patient.cardId, target.id, signal);
        const after = await read(patient, signal);
        if (
          after.patient.sheets.some((value) => value.id === target.id) ||
          after.patient.sheets.length !== sheets.length - 1 ||
          !sheets
            .filter((value) => value.id !== target.id)
            .every((before) =>
              after.patient.sheets.some((value) => sameSheet(value, before)),
            ) ||
          signal.aborted ||
          closed
        )
          throw new TreatmentSheetError("Unverified");
        return after;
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
