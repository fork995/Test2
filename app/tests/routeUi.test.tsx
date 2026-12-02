// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Workspace } from "../src/Workspace";
import { createDemoSession } from "../src/session";

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  localStorage.clear();
  history.replaceState(null, "", "/patients/patient-1/treatment-board");
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

it("restores an active patient direct link and follows popstate", async () => {
  const source = createDemoSession(),
    branches = await source.branches();
  await act(async () => {
    root.render(
      <Workspace
        source={source}
        branches={branches}
        onExpire={() => {}}
        onLogout={() => {}}
      />,
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(container.querySelector(".patient-hero-section h1")?.textContent).toBe(
    "Демо · Барс",
  );
  history.pushState(null, "", "/settings");
  await act(async () => window.dispatchEvent(new PopStateEvent("popstate")));
  expect(container.querySelector(".page-title h1")?.textContent).toBe(
    "Настройки",
  );
});

it("restores the exact archived record from a department deep link", async () => {
  history.replaceState(
    null,
    "",
    "/archive/departments/demo-department/patients/archive-patient-1/treatment-board",
  );
  const source = createDemoSession(),
    branches = await source.branches();
  await act(async () => {
    root.render(
      <Workspace
        source={source}
        branches={branches}
        onExpire={() => {}}
        onLogout={() => {}}
      />,
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(container.querySelector(".archive-card h1")?.textContent).toContain(
    "ДЕМО · Архив 2",
  );
  expect(container.textContent).toContain("доступна только для чтения");
});
