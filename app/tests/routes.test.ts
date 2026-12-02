// @vitest-environment jsdom
import { beforeEach, expect, it } from "vitest";
import {
  ROUTE_EVENT,
  navigate,
  parseRoute,
  routeHref,
  routePath,
} from "../src/routes";

beforeEach(() => {
  document.querySelectorAll('script[type="module"][src]').forEach((node) =>
    node.remove(),
  );
  const script = document.createElement("script");
  script.type = "module";
  script.src = "https://example.test/Test2/assets/main.js";
  document.head.append(script);
  history.replaceState(null, "", "/Test2/patients");
});

it("parses every required direct route under the hosting base", () => {
  expect(parseRoute("/Test2/patients")).toEqual({ kind: "patients" });
  expect(parseRoute("/Test2/patients/patient-1/treatment-board")).toEqual({
    kind: "patient-board",
    patientId: "patient-1",
  });
  expect(parseRoute("/Test2/patients/patient-1/personal-belongings")).toEqual({
    kind: "patient-belongings",
    patientId: "patient-1",
  });
  expect(parseRoute("/Test2/archive")).toEqual({ kind: "archive" });
  expect(parseRoute("/Test2/archive/patients/patient-1/treatment-board")).toEqual({
    kind: "archive-board",
    patientId: "patient-1",
  });
  expect(
    parseRoute(
      "/Test2/archive/departments/department-1/patients/patient-1/treatment-board",
    ),
  ).toEqual({
    kind: "archive-board",
    departmentId: "department-1",
    patientId: "patient-1",
  });
  expect(parseRoute("/Test2/settings")).toEqual({ kind: "settings" });
  expect(parseRoute("/Test2/patients/%2Fsecret/treatment-board").kind).toBe(
    "unknown",
  );
});

it("generates real base-aware links and updates history", () => {
  expect(routePath({ kind: "patient-board", patientId: "patient-1" })).toBe(
    "/patients/patient-1/treatment-board",
  );
  expect(routeHref({ kind: "settings" })).toBe("/Test2/settings");
  let events = 0;
  window.addEventListener(ROUTE_EVENT, () => events++, { once: true });
  navigate({ kind: "patient-board", patientId: "patient-1" });
  expect(location.pathname).toBe("/Test2/patients/patient-1/treatment-board");
  expect(events).toBe(1);
});

it("keeps the original base after navigation with a relative production script", () => {
  const script = document.querySelector<HTMLScriptElement>('script[type="module"][src]')!;
  script.setAttribute("src", "./assets/main.js");
  expect(routeHref({ kind: "patients" })).toBe("/Test2/patients");
  navigate({ kind: "patient-board", patientId: "patient-1" });
  expect(parseRoute()).toEqual({ kind: "patient-board", patientId: "patient-1" });
});

it("fixes the base before restoring a deep link with query and hash", async () => {
  const script = document.querySelector<HTMLScriptElement>('script[type="module"][src]')!;
  history.replaceState(null, '', '/Test2/');
  script.setAttribute('src', './assets/main.js');
  sessionStorage.setItem('clevervet.mobile.test3.pending-route.v1', '/Test2/patients/patient-1/treatment-board?x=1#part');
  const { vi } = await import('vitest');
  vi.resetModules();
  const routes = await import('../src/routes');
  routes.restorePendingRoute();
  expect(routes.parseRoute()).toEqual({kind:'patient-board', patientId:'patient-1'});
  expect(location.search).toBe('?x=1');
  expect(location.hash).toBe('#part');
  expect(routes.routeHref({kind:'patients'})).toBe('/Test2/patients');
});
