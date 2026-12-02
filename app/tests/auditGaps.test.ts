import { expect, it, vi } from "vitest";
import { API } from "../src/api";
import { createBranchSettingsApi } from "../src/branchSettingsApi";
import { checkSystemClock, CLOCK_SKEW_THRESHOLD_MS } from "../src/clockCheck";
import { createEntityApi } from "../src/entityApi";
import { normalizePatients } from "../src/model";
import { buildPatientUpdate, patientDraft } from "../src/patientEditing";
import { createInfusionReportApi } from "../src/reportApi";
import { maintenanceDailyVolume, solutionRate } from "../src/solution";

const signal = () => new AbortController().signal;

function rawPatient() {
  return {
    id: "patient-1",
    name: "Барс",
    gender: "MALE",
    severity: "MODERATE",
    weightKg: 8.5,
    age: { years: 4, months: 2, days: 3 },
    species: "Собака",
    breed: "Метис",
    castrated: true,
    cageNumber: "7",
    photo: "https://storage.yandexcloud.net/clevervet-patient-photos/p.jpg",
    owner: {
      name: "Иван",
      surname: "Иванов",
      patronymic: "Иванович",
      email: "owner@example.test",
    },
    untouched: { server: true },
    card: {
      id: "card-1",
      status: "ACTIVE",
      number: "A-1",
      hospital: "ROUND_THE_CLOCK",
      diagnoses: ["Диагноз"],
      allergies: "Нет",
      treatment: {
        sheets: [
          {
            id: "sheet-1",
            start: "2026-12-01T05:00:00.000Z",
            end: "2026-12-02T05:00:00.000Z",
            locked: false,
          },
        ],
      },
    },
  };
}

it("builds a lossless patient PUT without a photo field", () => {
  const patient = normalizePatients([rawPatient()])[0],
    draft = patientDraft(patient, "Europe/Moscow"),
    payload = buildPatientUpdate(patient, {
      ...draft,
      name: "Барс обновлённый",
      cardNumber: "A-2",
      weight: "9,25",
      diagnoses: "Первый\nВторой",
      allergies: "Пенициллин",
    });
  expect(payload).not.toHaveProperty("photo");
  expect(payload).toMatchObject({
    id: "patient-1",
    name: "Барс обновлённый",
    weightKg: 9.25,
    severity: "MODERATE",
    untouched: { server: true },
    card: {
      id: "card-1",
      status: "ACTIVE",
      number: "A-2",
      diagnoses: ["Первый", "Второй"],
      allergies: "Пенициллин",
    },
  });
});

it("uses the confirmed patient PUT and severity PATCH contracts", async () => {
  const calls: Array<{ url: string; method: string; body: unknown }> = [],
    fetcher = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({
        url: String(input),
        method: String(init?.method),
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      });
      return new Response(null, { status: 200 });
    }),
    api = createEntityApi("TOKEN", fetcher);
  await api.updatePatient(
    { branchId: "branch-1", departmentId: "department-1" },
    "patient-1",
    { id: "patient-1", name: "Барс" },
    signal(),
  );
  await api.setSeverity("branch-1", "patient-1", "SEVERE", signal());
  expect(calls).toEqual([
    {
      url: `${API}/branches/branch-1/departments/department-1/patients/patient-1`,
      method: "PUT",
      body: { id: "patient-1", name: "Барс" },
    },
    {
      url: `${API}/branches/branch-1/patients/patient-1/severity`,
      method: "PATCH",
      body: { severity: "SEVERE" },
    },
  ]);
});

it("calculates maintenance at and above 20 kg and rejects unsafe weights", () => {
  expect(maintenanceDailyVolume(20)).toBe(670);
  expect(solutionRate({ weightKg: 20, maintenance: true })).toBeCloseTo(
    670 / 24,
  );
  expect(maintenanceDailyVolume(21)).toBeCloseTo(21 * Math.pow(30, 0.75));
  expect(solutionRate({ weightKg: 21, maintenance: true })).toBeCloseTo(
    (21 * Math.pow(30, 0.75)) / 24,
  );
  for (const weight of [0, -1, NaN, Infinity]) {
    expect(maintenanceDailyVolume(weight)).toBeNull();
    expect(solutionRate({ weightKg: weight, maintenance: true })).toBeNull();
  }
});

it("accepts a zero infusion report and sends exact ISO boundaries", async () => {
  let request: RequestInit | undefined;
  const api = createInfusionReportApi("TOKEN", async (_url, init) => {
    request = init;
    return Response.json({
      total: { value: 0, units: "MILLILITRE" },
      range: {
        start: "2026-12-01T21:00:00.000Z",
        end: "2026-12-02T21:00:00.000Z",
      },
      creationDate: "2026-12-02T21:01:00.000Z",
    });
  });
  const report = await api.infusionVolume(
    "card-1",
    "2026-12-01T21:00:00.000Z",
    "2026-12-02T21:00:00.000Z",
    signal(),
  );
  expect(report.total).toBe(0);
  expect(report.units).toBe("мл");
  expect(JSON.parse(String(request?.body))).toEqual({
    start: "2026-12-01T21:00:00.000Z",
    end: "2026-12-02T21:00:00.000Z",
  });
});

it("uses exact branch settings bodies", async () => {
  const calls: Array<{ url: string; method: string; body: unknown }> = [],
    api = createBranchSettingsApi("TOKEN", async (url, init) => {
      calls.push({
        url: String(url),
        method: String(init?.method),
        body: JSON.parse(String(init?.body)),
      });
      return new Response(null, { status: 204 });
    });
  await api.setWorkShiftStart("branch-1", 8, signal());
  await api.addDepartment(
    "branch-1",
    {
      id: "department-2",
      name: "ОРИТ",
      creationDate: "2026-12-02T00:00:00.000Z",
    },
    signal(),
  );
  expect(calls).toEqual([
    {
      url: `${API}/branches/branch-1/work-shift-start`,
      method: "PATCH",
      body: { start: 8 },
    },
    {
      url: `${API}/branches/branch-1/departments`,
      method: "POST",
      body: {
        id: "department-2",
        name: "ОРИТ",
        creationDate: "2026-12-02T00:00:00.000Z",
      },
    },
  ]);
});

it("checks clock skew once per cache window without credentials", async () => {
  const now = Date.parse("2026-12-02T00:00:00.000Z");
  vi.spyOn(Date, "now").mockReturnValue(now);
  const fetcher = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    expect(init?.credentials).toBe("omit");
    expect(init?.headers).not.toHaveProperty("Authorization");
    return Response.json({
      datetime: new Date(now + CLOCK_SKEW_THRESHOLD_MS + 1).toISOString(),
    });
  });
  expect(await checkSystemClock(fetcher)).toMatchObject({ status: "skew" });
  expect(await checkSystemClock(fetcher)).toMatchObject({ status: "skew" });
  expect(fetcher).toHaveBeenCalledOnce();
  vi.restoreAllMocks();
});
