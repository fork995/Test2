import { expect, it, vi } from "vitest";
import { normalizePatients, type PatientEditable } from "../src/model";
import { createOperationsService, editDraft, OperationError } from "../src/operations";
import type { OperationsApi } from "../src/operationsApi";
import type { Source } from "../src/source";

const start = "2026-12-01T08:00:00.000Z";
function fixture() {
  return {
    id: "patient",
    name: "Барсик",
    gender: "MALE",
    severity: "MODERATE",
    weightKg: 4,
    age: { years: 2, months: 0, days: 0 },
    species: "Кошка",
    breed: "Домашняя",
    castrated: true,
    cageNumber: "7",
    photo: { url: "https://images.example.test/patient.jpg", saved: true },
    owner: { name: null, surname: null, patronymic: null, email: "owner@example.test" },
    card: {
      id: "card",
      status: "ACTIVE",
      hospital: "ROUND_THE_CLOCK",
      number: "42",
      diagnoses: ["Учебный диагноз"],
      allergies: null,
      treatment: {
        start,
        sheets: [{ id: "sheet", start, end: "2026-12-02T08:00:00.000Z", locked: false, creationDate: start }],
      },
      creationDate: start,
    },
    creationDate: start,
  };
}

function harness() {
  let raw = fixture();
  const reads: string[] = [];
  const source: Source = {
    demo: false,
    branches: async () => [{ id: "branch", name: "Филиал", workShiftStart: "08:00", departments: [{ id: "department", name: "ООИТ" }] }],
    patients: async () => { reads.push("GET patients"); return normalizePatients([structuredClone(raw)]); },
    chains: async () => [],
    close() {},
  };
  const api: OperationsApi = {
    updatePatient: vi.fn(async (_location, _id, body: PatientEditable) => {
      expect(body).not.toHaveProperty("photo");
      raw = { ...raw, ...body, owner: body.owner, card: body.card } as ReturnType<typeof fixture>;
    }),
    setSeverity: vi.fn(async (_branch, _id, severity) => { raw.severity = severity; }),
    addSheet: vi.fn(async (_card, sheet) => { raw.card.treatment.sheets.push({ ...sheet }); }),
    lockSheet: vi.fn(async (_card, sheetId) => {
      const sheet = raw.card.treatment.sheets.find((item) => item.id === sheetId);
      if (sheet) sheet.locked = true;
    }),
    deleteSheet: vi.fn(async (_card, sheetId) => {
      raw.card.treatment.sheets = raw.card.treatment.sheets.filter((item) => item.id !== sheetId);
    }),
    infusionReport: vi.fn(async () => ({ total: { value: 0, units: "MILLILITRE" }, range: { start, end: "2026-12-02T08:00:00.000Z" }, creationDate: "2026-12-02T09:00:00.000Z" })),
    setWorkShiftStart: vi.fn(), addDepartment: vi.fn(), close: vi.fn(),
  };
  const service = createOperationsService(source, api, () => ["branch", "department"]);
  service.setEnabled(true);
  return {
    service,
    api,
    reads,
    get patient() { return normalizePatients([structuredClone(raw)])[0]; },
    setName(name: string) { raw.name = name; },
    lockFirst() { raw.card.treatment.sheets[0].locked = true; },
  };
}

it("updates a patient only after preflight and confirms server values without sending photo", async () => {
  const h = harness(), baseline = h.patient.editable!, draft = editDraft(h.patient)!;
  draft.name = "Барс";
  const receipt = await h.service.updatePatient(h.patient, baseline, draft);
  expect(h.reads).toEqual(["GET patients", "GET patients"]);
  expect(h.api.updatePatient).toHaveBeenCalledTimes(1);
  expect(receipt.patient.name).toBe("Барс");
  expect(receipt.patient.photo).toBe("https://images.example.test/patient.jpg");
});

it("detects a stale patient before PUT and performs no write", async () => {
  const h = harness(), opened = h.patient, baseline = opened.editable!, draft = editDraft(opened)!;
  h.setName("Изменено в другом окне");
  await expect(h.service.updatePatient(opened, baseline, draft)).rejects.toBeInstanceOf(OperationError);
  expect(h.api.updatePatient).not.toHaveBeenCalled();
  expect(h.reads).toEqual(["GET patients"]);
});

it("preflights and verifies severity, while zero infusion volume stays valid", async () => {
  const h = harness();
  const severity = await h.service.setSeverity(h.patient, "MODERATE", "SEVERE");
  expect(severity.patient.severity).toBe("SEVERE");
  expect(h.reads).toEqual(["GET patients", "GET patients"]);
  const report = await h.service.report(severity.patient, Date.parse(start), Date.parse("2026-12-02T08:00:00.000Z"));
  expect(report.total).toBe(0);
  expect(report.units).toBe("мл");
});

it("creates the next local-day sheet and verifies deletion only after an empty-chain read", async () => {
  const h = harness();
  const created = await h.service.createSheet(h.patient, "UTC");
  expect(created.patient.sheets).toHaveLength(2);
  expect(created.patient.sheets[1].start).toBe(Date.parse("2026-12-02T08:00:00.000Z"));
  expect(h.api.addSheet).toHaveBeenCalledTimes(1);
  const removed = await h.service.deleteSheet(created.patient, created.patient.sheets[1]);
  expect(removed.patient.sheets).toHaveLength(1);
  expect(h.api.deleteSheet).toHaveBeenCalledTimes(1);
});

it("locks only an open sheet whose previous sheet is confirmed locked", async () => {
  const h = harness();
  const created = await h.service.createSheet(h.patient, "UTC");
  await expect(h.service.lockSheet(created.patient, created.patient.sheets[1])).rejects.toMatchObject({ kind: "Unavailable" });
  expect(h.api.lockSheet).not.toHaveBeenCalled();
  h.lockFirst();
  const fresh = h.patient;
  const locked = await h.service.lockSheet(fresh, fresh.sheets[1]);
  expect(locked.patient.sheets[1].locked).toBe(true);
});
