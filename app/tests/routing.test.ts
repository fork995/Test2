import { expect, it } from "vitest";
import { appBase, parseRoute, routePath } from "../src/routing";

it("parses all confirmed active, archive and settings routes", () => {
  expect(parseRoute("/patients", "", "localhost")).toEqual({ kind: "patients" });
  expect(parseRoute("/patients", "?view=general", "localhost")).toEqual({ kind: "general" });
  expect(parseRoute("/patients/patient-1/treatment-board", "", "localhost")).toEqual({ kind: "patient-board", patientId: "patient-1" });
  expect(parseRoute("/patients/patient-1/personal-belongings", "", "localhost")).toEqual({ kind: "belongings", patientId: "patient-1" });
  expect(parseRoute("/archive", "", "localhost")).toEqual({ kind: "archive" });
  expect(parseRoute("/archive/patients/patient-1/treatment-board", "", "localhost")).toEqual({ kind: "archive-patient", patientId: "patient-1" });
  expect(parseRoute("/archive/departments/dep-1/patients/patient-1/treatment-board", "", "localhost")).toEqual({ kind: "archive-patient", departmentId: "dep-1", patientId: "patient-1" });
  expect(parseRoute("/settings", "", "localhost")).toEqual({ kind: "settings" });
});

it("keeps the GitHub Pages repository base and rejects unsafe identifiers", () => {
  expect(appBase("/Test3/patients/patient-1/treatment-board", "fork995.github.io")).toBe("/Test3");
  expect(parseRoute("/Test3/patients/patient-1/treatment-board", "", "fork995.github.io")).toEqual({ kind: "patient-board", patientId: "patient-1" });
  expect(parseRoute("/patients/%2E%2E/treatment-board", "", "localhost")?.kind).toBe("unknown");
  expect(routePath({ kind: "archive-patient", departmentId: "dep-1", patientId: "patient-1" })).toBe("/archive/departments/dep-1/patients/patient-1/treatment-board");
});
