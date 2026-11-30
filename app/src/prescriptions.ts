import { CATEGORIES } from "./model";
import { medicationCalculation } from "./medication";
import { solutionRate } from "./solution";
import { ApiError, safeError } from "./api";
import {
  cardState,
  normalizeChains,
  instant,
  obj,
  type Chain,
  type Patient,
  type Revision,
  type Obj,
} from "./model";
import type { Source } from "./source";
import type { PrescriptionApi } from "./prescriptionApi";
import { newResultId } from "./resultWriter";
import { hourStart } from "./hourlySummary";
import { HOUR, validZone } from "./time";
import { isResultColor } from "./resultColors";
import {
  CONCENTRATION_SUBSTANCES,
  CONCENTRATION_VOLUMES,
  DOSAGE_SUBSTANCES,
  DOSAGE_VOLUMES,
  PRESCRIPTION_TIMES,
  PRESCRIPTION_ROUTES,
  ROUTES_BY_VOLUME,
} from "./prescriptionCatalog";
export type PrescriptionType = import("./model").Category;
export type PrescriptionAction =
  "activate" | "resume" | "revise" | "finish" | "adjustEnd" | "deleteRevision" | "deleteChain";
export interface PrescriptionDraft {
  name: string;
  type: PrescriptionType;
  start: string;
  periodicity: number | null;
  color: string;
  instruction: string;
  specifics?: Obj;
  zone: string;
}
export interface PrescriptionPayload {
  id: string;
  color: string;
  instruction: string;
  dates: { start: string; periodicity?: number };
  specifics?: Obj;
  results: never[];
  parentId?: string;
  creationDate: string;
}
export interface NewPrescriptionChain {
  id: string;
  name: string;
  type: PrescriptionType;
  prescription: PrescriptionPayload;
}
export interface PrescriptionReceipt {
  patient: Patient;
  chains: Chain[];
}
export class PrescriptionError extends Error {
  constructor(
    public kind:
      | "Disabled"
      | "Busy"
      | "Invalid"
      | "Conflict"
      | "History"
      | "Unavailable"
      | "Partial"
      | "PartialActivation"
      | "PartialRecoverable"
      | "PartialActivationRecoverable"
      | "Unverified",
    public snapshot?: Chain[],
    public causeError?: unknown,
  ) {
    super(kind);
    this.name = "PrescriptionError";
  }
}
export function prescriptionError(e: unknown) {
  if (!(e instanceof PrescriptionError)) return safeError(e);
  return (
    {
      Disabled: "Редактирование отключено.",
      Busy: "Дождитесь завершения предыдущего действия.",
      Invalid: "Проверьте обязательные поля, числа и единицы.",
      Conflict:
        "Назначение изменилось. Обновите данные и откройте форму заново.",
      History:
        "Удаление недоступно: есть отметки, дочерние редакции или заблокированная история.",
      Unavailable: "Период действия или доступность листа не подтверждены.",
      Partial:
        "Предыдущая редакция завершена, но новая редакция не подтверждена. Показано перечитанное состояние. Проверьте назначение перед дальнейшими действиями.",
      PartialActivation:
        "Исходная пустая строка удалена, но новая строка не подтверждена. Проверьте перечитанные данные перед восстановлением назначения. Не повторяйте операцию вслепую.",
      PartialRecoverable:
        "Предыдущая редакция завершена, новая не подтверждена. Можно проверить состояние и восстановить новую редакцию.",
      PartialActivationRecoverable:
        "Исходная пустая строка удалена, новая не подтверждена. Можно проверить состояние и восстановить назначение.",
      Unverified:
        "Изменение не подтверждено. Сервер мог принять запрос. Обновите данные и проверьте назначение перед повтором.",
    }[e.kind] +
    (e.causeError instanceof ApiError
      ? ` ${e.causeError.kind === "Http" ? "Сервер отклонил запрос." : safeError(e.causeError)}`
      : "")
  );
}
const positive = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) && v > 0;
function validQuantity(
  value: unknown,
  substances: object,
  volumes: object,
  timeAllowed: boolean,
) {
  const q = obj(value),
    u = obj(q.units);
  return (
    positive(q.value) &&
    Object.hasOwn(substances, String(u.substance)) &&
    Object.hasOwn(volumes, String(u.volume)) &&
    (!timeAllowed
      ? u.time == null
      : u.time == null || Object.hasOwn(PRESCRIPTION_TIMES, String(u.time)))
  );
}
export function draftProblem(
  d: PrescriptionDraft,
  existingColor?: string,
): string | null {
  if (
    !validZone(d.zone) ||
    !CATEGORIES.includes(d.type) ||
    !d.name.trim() ||
    instant(d.start) === null ||
    !(
      isResultColor(d.color) ||
      (!!existingColor?.trim() && d.color === existingColor)
    ) ||
    typeof d.instruction !== "string" ||
    !(
      d.periodicity === null ||
      (typeof d.periodicity === "number" &&
        Number.isFinite(d.periodicity) &&
        Number.isInteger(d.periodicity) &&
        d.periodicity >= 0 &&
        d.periodicity <= 24)
    )
  )
    return "Проверьте название, начало, периодичность и цвет.";
  if (d.type === "SOLUTION")
    return solutionRate(obj(d.specifics)) === null
      ? "Проверьте компоненты инфузии и массу. Поддержание для массы более 20 кг пока недоступно."
      : null;
  if (d.type !== "MEDICATION")
    return d.specifics === undefined
      ? null
      : "У этой группы не должно быть лекарственных параметров.";
  const s = obj(d.specifics),
    den = obj(obj(s.concentration).units).volume;
  if (
    !validQuantity(
      s.concentration,
      CONCENTRATION_SUBSTANCES,
      CONCENTRATION_VOLUMES,
      false,
    ) ||
    !validQuantity(s.dosage, DOSAGE_SUBSTANCES, DOSAGE_VOLUMES, true) ||
    !Object.hasOwn(PRESCRIPTION_ROUTES, String(s.route)) ||
    !ROUTES_BY_VOLUME[String(den)]?.includes(String(s.route)) ||
    !["DOSAGE", "TOTAL_SUBSTANCE", "TOTAL_VOLUME"].includes(String(s.viewMode))
  )
    return "Проверьте концентрацию, дозировку, единицы и путь введения.";
  if (
    (obj(obj(s.dosage).units).volume === "KILOGRAM" && !positive(s.weightKg)) ||
    (s.weightKg != null && !positive(s.weightKg))
  )
    return "Укажите корректную массу для расчёта.";
  const calc = medicationCalculation(s);
  if (!calc.total || !calc.amount || calc.warnings.length)
    return "Расчёт количества препарата не подтверждён.";
  if (
    obj(obj(s.dosage).units).substance === "MILLILITRE" &&
    obj(obj(s.concentration).units).substance !== "MILLILITRE"
  )
    return "Размерности дозы и концентрации несовместимы.";
  if (den === "VIAL" && s.solvent == null)
    return "Укажите объём восстановления флакона.";
  const time = obj(obj(s.dosage).units).time;
  if (time != null && s.route !== "INTRAVENOUS")
    return "ИПС доступна только для внутривенного введения.";
  if (time != null && d.periodicity !== 1)
    return "Для ИПС выберите периодичность 1 час.";
  if (s.supplementarySolvent != null) {
    const v = obj(s.supplementarySolvent).volume;
    if (
      calc.amount.unit !== "MILLILITRE" ||
      typeof v !== "number" ||
      !Number.isFinite(v) ||
      v < 0 ||
      !Number.isFinite(calc.amount.value + v)
    )
      return "Проверьте дополнительное разведение.";
  }
  return null;
}
export function makePrescription(
  d: PrescriptionDraft,
  parentId?: string,
  existingColor?: string,
): PrescriptionPayload {
  if (draftProblem(d, existingColor)) throw new PrescriptionError("Invalid");
  return {
    id: newResultId(),
    color: d.color,
    instruction: d.instruction,
    dates: {
      start: new Date(instant(d.start)!).toISOString(),
      ...(d.periodicity === null ? {} : { periodicity: d.periodicity }),
    },
    ...(["MEDICATION", "SOLUTION"].includes(d.type)
      ? { specifics: structuredClone(d.specifics) }
      : {}),
    results: [],
    ...(parentId ? { parentId } : {}),
    creationDate: new Date().toISOString(),
  };
}
const canonical = (v: unknown): string =>
  Array.isArray(v)
    ? `[${v.map(canonical).join(",")}]`
    : v && typeof v === "object"
      ? `{${Object.entries(v)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, x]) => JSON.stringify(k) + ":" + canonical(x))
          .join(",")}}`
      : (JSON.stringify(v) ?? "undefined");
// Compare instants, not equivalent ISO spellings returned by different serializers.
const chainState = (chain: Chain) =>
  canonical({
    ...chain,
    elements: chain.elements.map((r) => ({
      ...r,
      rawStart: r.start ?? r.rawStart,
      rawEnd: r.end ?? r.rawEnd,
      created: instant(r.created) ?? r.created,
      results: [...r.results]
        .sort((a, b) => a.id.localeCompare(b.id))
        .map((x) => ({
          ...x,
          hour: x.at ?? x.hour,
          created: instant(x.created) ?? x.created,
        })),
    })),
  });
const chainsState = (chains: Chain[]) =>
  [...chains]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map(chainState)
    .join("\n");
export function deletionProblem(
  chain: Chain,
  revisionOnly = false,
  allowHistory = false,
): string | null {
  const last = chain.elements.at(-1);
  if (
    !last ||
    (revisionOnly && chain.elements.length < 2) ||
    (revisionOnly && chain.elements.some((r) => r.parentId === last.id)) ||
    (revisionOnly ? [last] : chain.elements).some((r) => r.results.length > 0 && (revisionOnly || !allowHistory || r.start === null || r.results.some(result => result.at === null)))
  )
    return "Удаление недоступно: есть отметки или удаляется не последняя редакция.";
  return null;
}
export function earliestRevisionEnd(r: Revision, zone: string): number | null {
  if (r.start === null || r.results.some((x) => x.at === null)) return null;
  return r.results.reduce(
    (min, x) => Math.max(min, x.at! + HOUR),
    hourStart(r.start, zone) + HOUR,
  );
}
export interface PrescriptionService {
  setEnabled(v: boolean): void;
  create(
    patient: Patient,
    draft: PrescriptionDraft,
  ): Promise<PrescriptionReceipt>;
  activate(patient: Patient, chain: Chain, draft: PrescriptionDraft): Promise<PrescriptionReceipt>;
  recoverActivation(patient: Patient): Promise<PrescriptionReceipt>;
  recoverRevision(patient: Patient): Promise<PrescriptionReceipt>;
  resume(patient: Patient, chain: Chain, draft: PrescriptionDraft): Promise<PrescriptionReceipt>;
  revise(
    patient: Patient,
    chain: Chain,
    draft: PrescriptionDraft,
  ): Promise<PrescriptionReceipt>;
  finish(
    patient: Patient,
    chain: Chain,
    end: string,
    zone: string,
  ): Promise<PrescriptionReceipt>;
  adjustEnd(patient: Patient, chain: Chain, end: string, zone: string): Promise<PrescriptionReceipt>;
  deleteRevision(patient: Patient, chain: Chain): Promise<PrescriptionReceipt>;
  deleteChain(patient: Patient, chain: Chain, confirmHistory?: boolean): Promise<PrescriptionReceipt>;
  close(): void;
}
export function createPrescriptionService(
  reader: Source,
  api: PrescriptionApi,
  readPatient: (p: Patient, s: AbortSignal) => Promise<Patient>,
): PrescriptionService {
  let enabled = false,
    closed = false,
    busy: AbortController | null = null;
  let pending: { patientId: string; cardId: string; body: NewPrescriptionChain; remaining: Chain[]; expected: Chain[]; start: number; retryPermitted: boolean } | null = null;
  let pendingRevision: { patientId: string; cardId: string; chainId: string; body: PrescriptionPayload; remaining: Chain[]; expected: Chain[]; start: number; retryPermitted: boolean } | null = null;
  async function change(
    patient: Patient,
    action: "create" | PrescriptionAction,
    original?: Chain,
    draft?: PrescriptionDraft,
    end?: string,
    zone = "Europe/Moscow",
    confirmHistory = false,
  ): Promise<PrescriptionReceipt> {
    if (closed || !enabled) throw new PrescriptionError("Disabled");
    if (busy) throw new PrescriptionError("Busy");
    if (draft && draftProblem(draft, original?.elements.at(-1)?.color))
      throw new PrescriptionError("Invalid");
    const signalController = new AbortController();
    busy = signalController;
    const signal = signalController.signal;
    let expected: Chain[] | undefined;
    let activationId: string | undefined;
    let sent = false,
      finished = false,
      before: Chain[] = [];
    let freshPatient = patient;
    const checkEnabled = () => {
      if (closed || !enabled || signal.aborted)
        throw new PrescriptionError("Disabled");
    };
    const read = () => reader.chains(patient.cardId, signal, true);
    try {
      freshPatient = await readPatient(patient, signal);
      if (
        freshPatient.id !== patient.id ||
        freshPatient.cardId !== patient.cardId ||
        cardState(freshPatient) !== "active"
      )
        throw new PrescriptionError("Unavailable");
      before = await read();
      checkEnabled();
      const matches = before.filter((c) => c.id === original?.id),
        chain = matches[0],
        last = chain?.elements.at(-1);
      if (
        action !== "create" &&
        (!original ||
          matches.length !== 1 ||
          chainState(chain) !== chainState(original) ||
          !last?.idConfirmed ||
          chain.elements.filter((r) => r.id === last.id).length !== 1)
      )
        throw new PrescriptionError("Conflict");
      if (chain && chain.elements.length > 1) {
        const elements = chain.elements;
        const ids = new Set(elements.map((r) => r.id));
        const linear = ids.size === elements.length && elements.every((r, i) => {
          if (!r.idConfirmed || r.start === null) return false;
          if (i === 0) return !r.parentId;
          const previous = elements[i - 1];
          return r.parentId === previous.id && previous.start !== null && previous.end !== null && previous.end <= r.start && previous.start < r.start;
        });
        if (!linear) throw new PrescriptionError("Unavailable");
      }
      if (chain && !CATEGORIES.includes(chain.type as PrescriptionType))
        throw new PrescriptionError("Unavailable");
      if (action === "activate" && (chain!.elements.length !== 1 || last!.start !== null || !!last!.rawStart || !!last!.rawEnd || last!.results.length > 0 || !!last!.parentId || draft!.type !== chain!.type || draft!.name !== chain!.name || draft!.periodicity === null))
        throw new PrescriptionError("History");
      if (
        last &&
        ((last.rawEnd && last.end === null) ||
          (last.end !== null && last.endSource !== "endDate"))
      )
        throw new PrescriptionError("Unavailable");
      let time = instant(draft?.start ?? end ?? "");
      if (action.startsWith("delete")) time = Date.now();
      if (time === null || !Number.isFinite(time))
        throw new PrescriptionError("Invalid");
      const ending = action === "finish" || action === "revise" || action === "adjustEnd";
      const sheets = freshPatient.sheets.filter((s) =>
        ending
          ? s.start < time! && time! <= s.end
          : s.start <= time! && time! < s.end,
      );
      if (
        sheets.length !== 1 ||
        sheets[0].source !== "direct" ||
        sheets[0].locked !== false
      )
        throw new PrescriptionError("Unavailable");
      if (ending) {
        const minimum = earliestRevisionEnd(last!, draft?.zone ?? zone);
        if (
          minimum === null ||
          (action === "adjustEnd" ? last!.end === null : last!.end !== null) ||
          time < minimum ||
          time !== hourStart(time, draft?.zone ?? zone)
        )
          throw new PrescriptionError("Unavailable");
        if (action === "adjustEnd" && freshPatient.sheets.some((s) => s.locked !== false && s.start < Math.max(time!, last!.end!) && s.end > Math.min(time!, last!.end!)))
          throw new PrescriptionError("Unavailable");
      }
      if (action === "resume" && (last!.end === null || last!.end > Date.now() || last!.start === null || time < last!.end || draft!.type !== chain!.type || draft!.name !== chain!.name))
        throw new PrescriptionError("Unavailable");
      if (
        action === "revise" &&
        (draft!.type !== chain!.type || draft!.name !== chain!.name)
      )
        throw new PrescriptionError("Invalid");
      if (action.startsWith("delete")) {
        if (deletionProblem(chain!, action === "deleteRevision", action === "deleteChain" && confirmHistory))
          throw new PrescriptionError("History");
        const affected =
          action === "deleteRevision" ? [last!] : chain!.elements;
        if (affected.some((r) => r.results.some((result) => {
          if (result.at === null) return true;
          const resultSheets = freshPatient.sheets.filter((s) => s.start <= result.at! && result.at! < s.end);
          return resultSheets.length !== 1 || resultSheets[0].source !== "direct" || resultSheets[0].locked !== false;
        }))) throw new PrescriptionError("History");
        if (
          affected.some(
            (r) =>
              r.start !== null &&
              freshPatient.sheets.some(
                (s) =>
                  s.locked !== false &&
                  s.start < (r.end ?? Infinity) &&
                  s.end > r.start!,
              ),
          )
        )
          throw new PrescriptionError("History");
      }
      const replacement =
        action === "revise" || action === "resume"
          ? makePrescription(draft!, last!.id, last!.color)
          : undefined;
      if (
        replacement &&
        before.some(
          (c) =>
            c.id === replacement.id ||
            c.elements.some((r) => r.id === replacement.id),
        )
      )
        throw new PrescriptionError("Conflict");
      expected = structuredClone(before);
      if (action === "activate") {
        const body: NewPrescriptionChain = { id: newResultId(), name: chain!.name, type: draft!.type, prescription: makePrescription(draft!, undefined, last!.color) };
        activationId = body.id;
        if (before.some((c) => c.id === body.id || c.elements.some((r) => r.id === body.prescription.id)) || body.id === body.prescription.id) throw new PrescriptionError("Conflict");
        expected = expected.filter((c) => c.id !== chain!.id);
        const remaining = structuredClone(expected);
        const completed = structuredClone(expected);
        completed.push(normalizeChains([{ ...body, elements: [body.prescription] }])[0]);
        pending = { patientId: patient.id, cardId: patient.cardId, body, remaining, expected: completed, start: time, retryPermitted: false };
        checkEnabled();
        sent = true;
        await api.deleteChain(patient.cardId, chain!.id, signal);
        finished = true;
        pending.retryPermitted = true;
        const deleted = await read();
        if (chainsState(deleted) !== chainsState(expected)) throw new PrescriptionError("Unverified", deleted);
        expected.push(normalizeChains([{ ...body, elements: [body.prescription] }])[0]);
        checkEnabled();
        pending.retryPermitted = false;
        try { await api.create(patient.cardId, body, signal); }
        catch (e) { pending.retryPermitted = e instanceof ApiError && e.kind === "Http"; throw e; }
      } else if (action === "resume") {
        expected.find((c) => c.id === chain!.id)!.elements.push(normalizeChains([{ id: chain!.id, elements: [replacement!] }])[0].elements[0]);
        checkEnabled();
        sent = true;
        await api.addRevision(patient.cardId, chain!.id, replacement!, signal);
      } else if (action === "create") {
        const body: NewPrescriptionChain = {
          id: newResultId(),
          name: draft!.name.trim(),
          type: draft!.type,
          prescription: makePrescription(draft!),
        };
        if (
          before.some(
            (c) =>
              c.id === body.id ||
              c.elements.some((r) => r.id === body.prescription.id),
          ) ||
          body.id === body.prescription.id
        )
          throw new PrescriptionError("Conflict");
        expected.push(
          normalizeChains([{ ...body, elements: [body.prescription] }])[0],
        );
        checkEnabled();
        sent = true;
        await api.create(patient.cardId, body, signal);
      } else if (ending) {
        const iso = new Date(time).toISOString(),
          expectedChain = expected.find((c) => c.id === chain!.id)!;
        const expectedLast = expectedChain.elements.at(-1)!;
        expectedLast.end = time;
        expectedLast.rawEnd = iso;
        expectedLast.endSource = "endDate";
        checkEnabled();
        sent = true;
        if (action === "adjustEnd") await api.adjustEndDate(patient.cardId, chain!.id, last!.id, iso, signal);
        else await api.finish(patient.cardId, chain!.id, last!.id, iso, signal);
        finished = true;
        if (action === "revise") {
          const remaining = structuredClone(expected);
          const completed = structuredClone(expected);
          completed.find(c => c.id === chain!.id)!.elements.push(normalizeChains([{ id: chain!.id, elements: [replacement!] }])[0].elements[0]);
          pendingRevision = { patientId: patient.id, cardId: patient.cardId, chainId: chain!.id, body: replacement!, remaining, expected: completed, start: time, retryPermitted: true };
        }
        const stopped = await read();
        if (chainsState(stopped) !== chainsState(expected))
          throw new PrescriptionError("Unverified", stopped);
        if (action === "revise") {
          const payload = replacement!;
          expectedChain.elements.push(
            normalizeChains([{ id: chain!.id, elements: [payload] }])[0]
              .elements[0],
          );
          checkEnabled();
          pendingRevision!.retryPermitted = false;
          try { await api.addRevision(patient.cardId, chain!.id, payload, signal); }
          catch (e) { pendingRevision!.retryPermitted = e instanceof ApiError && e.kind === "Http"; throw e; }
        } else return { patient: freshPatient, chains: stopped };
      } else if (action === "deleteRevision") {
        expected.find((c) => c.id === chain!.id)!.elements.pop();
        checkEnabled();
        sent = true;
        await api.deleteRevision(patient.cardId, chain!.id, last!.id, signal);
      } else {
        expected = expected.filter((c) => c.id !== chain!.id);
        checkEnabled();
        sent = true;
        await api.deleteChain(patient.cardId, chain!.id, signal);
      }
      const verified = await read();
      if (
        closed ||
        signal.aborted ||
        chainsState(verified) !== chainsState(expected)
      )
        throw new PrescriptionError("Unverified", verified);
      if (action === "activate") {
        pending = null;
        const replacement = verified.find(c => c.id === activationId);
        if (replacement) {
          verified.splice(verified.indexOf(replacement), 1);
          verified.splice(Math.min(before.findIndex(c => c.id === original!.id), verified.length), 0, replacement);
        }
      }
      if (action === "revise") pendingRevision = null;
      return { patient: freshPatient, chains: verified };
    } catch (e) {
      if (!sent) throw e;
      let snapshot: Chain[] | undefined;
      try {
        snapshot = await read();
      } catch {
        /* Unverified state must never be represented as success. */
      }
      if (action === "activate" && !finished && pending && snapshot && chainsState(snapshot) === chainsState(pending.remaining)) {
        pending.retryPermitted = true;
        throw new PrescriptionError("PartialActivationRecoverable", snapshot, e);
      }
      if (snapshot && expected && chainsState(snapshot) === chainsState(expected) && (action !== "activate" || expected.some((c) => c.id !== original?.id && !before.some((b) => b.id === c.id))) && (action !== "revise" || expected.find((c) => c.id === original?.id)!.elements.length > original!.elements.length)) {
        if (action === "activate") pending = null;
        if (action === "revise") pendingRevision = null;
        return { patient: freshPatient, chains: snapshot };
      }
      if (finished && action === "activate")
        throw new PrescriptionError(pending?.retryPermitted ? "PartialActivationRecoverable" : "PartialActivation", snapshot, e);
      if (finished && action === "revise")
        throw new PrescriptionError(pendingRevision?.retryPermitted ? "PartialRecoverable" : "Partial", snapshot, e);
      if (e instanceof PrescriptionError && e.kind === "Unverified")
        throw new PrescriptionError("Unverified", snapshot, e.causeError);
      if (
        e instanceof ApiError &&
        [401, 403, 409, 412].includes(e.status ?? 0)
      ) {
        if (snapshot && chainsState(snapshot) === chainsState(before)) throw e;
      }
      throw new PrescriptionError("Unverified", snapshot, e);
    } finally {
      if (busy === signalController) busy = null;
    }
  }
  return {
    setEnabled(v) {
      enabled = v && !closed;
      if (!enabled) busy?.abort();
    },
    create: (p, d) => change(p, "create", undefined, d),
    activate: (p, c, d) => change(p, "activate", c, d),
    async recoverActivation(patient) {
      if (!enabled || closed) throw new PrescriptionError("Disabled");
      if (busy) throw new PrescriptionError("Busy");
      const saved = pending;
      if (!saved || !saved.retryPermitted || saved.patientId !== patient.id || saved.cardId !== patient.cardId) throw new PrescriptionError("Unavailable");
      const controller = new AbortController();
      busy = controller;
      const signal = controller.signal;
      const read = () => reader.chains(patient.cardId, signal, true);
      try {
        const currentPatient = await readPatient(patient, signal);
        if (currentPatient.id !== patient.id || currentPatient.cardId !== patient.cardId || cardState(currentPatient) !== "active") throw new PrescriptionError("Unavailable");
        const sheets = currentPatient.sheets.filter((s) => s.start <= saved.start && saved.start < s.end && s.source === "direct" && s.locked === false);
        if (sheets.length !== 1) throw new PrescriptionError("Unavailable");
        let current = await read();
        if (chainsState(current) === chainsState(saved.expected)) { pending = null; return { patient: currentPatient, chains: current }; }
        if (chainsState(current) !== chainsState(saved.remaining)) throw new PrescriptionError("Conflict", current);
        saved.retryPermitted = false;
        try { await api.create(patient.cardId, saved.body, signal); } catch (e) {
          saved.retryPermitted = e instanceof ApiError && e.kind === "Http";
          try { current = await read(); } catch { throw new PrescriptionError("Unverified", undefined, e); }
          if (chainsState(current) !== chainsState(saved.expected)) throw new PrescriptionError(saved.retryPermitted ? "PartialActivationRecoverable" : "PartialActivation", current, e);
          pending = null;
          return { patient: currentPatient, chains: current };
        }
        current = await read();
        if (chainsState(current) !== chainsState(saved.expected)) throw new PrescriptionError("Unverified", current);
        pending = null;
        return { patient: currentPatient, chains: current };
      } finally { if (busy === controller) busy = null; }
    },
    async recoverRevision(patient) {
      if (!enabled || closed) throw new PrescriptionError("Disabled");
      if (busy) throw new PrescriptionError("Busy");
      const saved = pendingRevision;
      if (!saved || !saved.retryPermitted || saved.patientId !== patient.id || saved.cardId !== patient.cardId) throw new PrescriptionError("Unavailable");
      const controller = new AbortController();
      busy = controller;
      const signal = controller.signal;
      const read = () => reader.chains(patient.cardId, signal, true);
      try {
        const currentPatient = await readPatient(patient, signal);
        if (currentPatient.id !== patient.id || currentPatient.cardId !== patient.cardId || cardState(currentPatient) !== "active") throw new PrescriptionError("Unavailable");
        const sheets = currentPatient.sheets.filter((s) => s.start <= saved.start && saved.start < s.end && s.source === "direct" && s.locked === false);
        if (sheets.length !== 1) throw new PrescriptionError("Unavailable");
        let current = await read();
        if (chainsState(current) === chainsState(saved.expected)) { pendingRevision = null; return { patient: currentPatient, chains: current }; }
        if (chainsState(current) !== chainsState(saved.remaining)) throw new PrescriptionError("Conflict", current);
        saved.retryPermitted = false;
        try { await api.addRevision(patient.cardId, saved.chainId, saved.body, signal); } catch (e) {
          saved.retryPermitted = e instanceof ApiError && e.kind === "Http";
          try { current = await read(); } catch { throw new PrescriptionError("Unverified", undefined, e); }
          if (chainsState(current) !== chainsState(saved.expected)) throw new PrescriptionError(saved.retryPermitted ? "PartialRecoverable" : "Partial", current, e);
          pendingRevision = null;
          return { patient: currentPatient, chains: current };
        }
        current = await read();
        if (chainsState(current) !== chainsState(saved.expected)) throw new PrescriptionError("Unverified", current);
        pendingRevision = null;
        return { patient: currentPatient, chains: current };
      } finally { if (busy === controller) busy = null; }
    },
    resume: (p, c, d) => change(p, "resume", c, d),
    revise: (p, c, d) => change(p, "revise", c, d),
    finish: (p, c, e, z) => change(p, "finish", c, undefined, e, z),
    adjustEnd: (p, c, e, z) => change(p, "adjustEnd", c, undefined, e, z),
    deleteRevision: (p, c) => change(p, "deleteRevision", c),
    deleteChain: (p, c, confirmHistory = false) => change(p, "deleteChain", c, undefined, undefined, undefined, confirmHistory),
    close() {
      closed = true;
      enabled = false;
      pending = null;
      pendingRevision = null;
      busy?.abort();
      api.close();
    },
  };
}
