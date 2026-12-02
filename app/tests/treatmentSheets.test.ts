import { expect, it } from "vitest";
import { normalizePatients, type Chain } from "../src/model";
import type { Source } from "../src/source";
import type {
  TreatmentSheetApi,
  TreatmentSheetPayload,
} from "../src/treatmentSheetApi";
import {
  createTreatmentSheetService,
  nextTreatmentSheet,
} from "../src/treatmentSheets";

const first = {
  id: "sheet-1",
  start: "2026-12-01T05:00:00.000Z",
  end: "2026-12-02T05:00:00.000Z",
  locked: false,
  creationDate: "2026-12-01T04:00:00.000Z",
};

it("preflights, writes once and verifies create, lock and safe delete", async () => {
  let raw = {
      id: "patient-1",
      name: "Барс",
      severity: "MODERATE",
      card: {
        id: "card-1",
        status: "ACTIVE",
        treatment: { sheets: [first] },
      },
    },
    chains: Chain[] = [],
    patientReads = 0;
  const writes: string[] = [],
    source = {
      demo: false,
      branches: async () => [],
      patients: async () => {
        patientReads++;
        return normalizePatients([structuredClone(raw)]);
      },
      chains: async () => structuredClone(chains),
      close() {},
    } as Source,
    api: TreatmentSheetApi = {
      async create(_card, body: TreatmentSheetPayload) {
        writes.push(`create:${body.id}`);
        raw.card.treatment.sheets.push(body);
      },
      async lock(_card, sheet) {
        writes.push(`lock:${sheet}`);
        const target = raw.card.treatment.sheets.find((value) => value.id === sheet);
        if (target) target.locked = true;
      },
      async remove(_card, sheet) {
        writes.push(`remove:${sheet}`);
        raw.card.treatment.sheets = raw.card.treatment.sheets.filter(
          (value) => value.id !== sheet,
        );
      },
      close() {},
    },
    service = createTreatmentSheetService(source, api, () => ["branch-1", "department-1"]);
  service.setEnabled(true);
  let patient = normalizePatients([structuredClone(raw)])[0];
  const locked = await service.lock(patient, patient.sheets[0]);
  patient = locked.patient;
  const proposal = nextTreatmentSheet(
    patient,
    "Europe/Moscow",
    Date.parse("2026-12-02T00:00:00.000Z"),
  );
  expect(proposal).not.toBeNull();
  const created = await service.create(patient, proposal!);
  patient = created.patient;
  expect(patient.sheets).toHaveLength(2);
  const removed = await service.remove(patient, patient.sheets[1]);
  expect(removed.patient.sheets).toHaveLength(1);
  expect(writes).toEqual([
    "lock:sheet-1",
    `create:${proposal!.id}`,
    `remove:${proposal!.id}`,
  ]);
  expect(patientReads).toBe(6);

  chains = [
    {
      id: "chain-1",
      name: "Назначение",
      type: "MEDICATION",
      elements: [],
    },
  ];
  service.close();
});
