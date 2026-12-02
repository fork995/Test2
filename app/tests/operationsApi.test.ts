import { expect, it, vi } from "vitest";
import { API } from "../src/api";
import { createOperationsApi } from "../src/operationsApi";
import type { PatientEditable } from "../src/model";

const signal = () => new AbortController().signal;
const patient = {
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
  owner: { name: null, surname: null, patronymic: null, email: "owner@example.test" },
  card: {
    id: "card",
    status: "ACTIVE",
    hospital: "ROUND_THE_CLOCK",
    number: "42",
    diagnoses: ["Учебный диагноз"],
    allergies: null,
    treatment: { start: "2026-12-01T08:00:00.000Z", sheets: [] },
    creationDate: "2026-12-01T08:00:00.000Z",
  },
  creationDate: "2026-12-01T08:00:00.000Z",
} satisfies PatientEditable;

it("uses the confirmed operation paths, methods and payloads", async () => {
  const fetcher = vi.fn(async (url: string | URL | Request, _options?: RequestInit) =>
    String(url).endsWith("/reports/infusion-volume")
      ? new Response(JSON.stringify({ total: { value: 0, units: "MILLILITRE" }, range: { start: "2026-12-01T08:00:00.000Z", end: "2026-12-02T08:00:00.000Z" }, creationDate: "2026-12-02T09:00:00.000Z" }), { status: 200, headers: { "Content-Type": "application/json" } })
      : new Response(null, { status: 204 }),
  );
  const api = createOperationsApi("TOKEN", fetcher);
  await api.updatePatient({ branchId: "branch", departmentId: "department" }, "patient", patient, signal());
  await api.setSeverity("branch", "patient", "SEVERE", signal());
  await api.addSheet("card", { id: "sheet", start: "2026-12-02T08:00:00.000Z", end: "2026-12-03T08:00:00.000Z", locked: false, creationDate: "2026-12-02T07:00:00.000Z" }, signal());
  await api.lockSheet("card", "sheet", signal());
  await api.deleteSheet("card", "sheet", signal());
  const report = await api.infusionReport("card", { start: "2026-12-01T08:00:00.000Z", end: "2026-12-02T08:00:00.000Z" }, signal());
  await api.setWorkShiftStart("branch", 8, signal());
  await api.addDepartment("branch", { id: "new-department", name: "ООИТ", creationDate: "2026-12-02T08:00:00.000Z" }, signal());

  const calls = fetcher.mock.calls.map(([url, options]) => ({
    path: String(url).replace(API, ""),
    method: options?.method,
    body: options?.body ? JSON.parse(String(options.body)) : undefined,
  }));
  expect(calls.map(({ path, method }) => [path, method])).toEqual([
    ["/branches/branch/departments/department/patients/patient", "PUT"],
    ["/branches/branch/patients/patient/severity", "PATCH"],
    ["/medical-records/card/treatment-sheets", "POST"],
    ["/medical-records/card/treatment-sheets/sheet/locked", "PATCH"],
    ["/medical-records/card/treatment-sheets/sheet", "DELETE"],
    ["/medical-records/card/reports/infusion-volume", "POST"],
    ["/branches/branch/work-shift-start", "PATCH"],
    ["/branches/branch/departments", "POST"],
  ]);
  expect(calls[0].body).toEqual(patient);
  expect(calls[0].body).not.toHaveProperty("photo");
  expect(calls[1].body).toEqual({ severity: "SEVERE" });
  expect(calls[3].body).toBeUndefined();
  expect(calls[6].body).toEqual({ start: 8 });
  expect(report.total.value).toBe(0);
});

it("stops on forbidden responses and never retries a write", async () => {
  const fetcher = vi.fn(async () => new Response(null, { status: 403 }));
  const api = createOperationsApi("TOKEN", fetcher);
  await expect(api.setSeverity("branch", "patient", "SEVERE", signal())).rejects.toMatchObject({ kind: "Forbidden", status: 403 });
  expect(fetcher).toHaveBeenCalledTimes(1);
});
