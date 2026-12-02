export type AppRoute =
  | { kind: "patients" }
  | { kind: "general" }
  | { kind: "patient-board"; patientId: string }
  | { kind: "belongings"; patientId: string }
  | { kind: "archive" }
  | { kind: "archive-patient"; patientId: string; departmentId?: string }
  | { kind: "settings" }
  | { kind: "unknown"; path: string };

const id = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/;

export function appBase(pathname = location.pathname, hostname = location.hostname): string {
  if (hostname.endsWith("github.io")) {
    const first = pathname.split("/").filter(Boolean)[0];
    return first ? `/${first}` : "";
  }
  return "";
}

export function parseRoute(pathname = location.pathname, search = location.search, hostname = location.hostname): AppRoute | null {
  const base = appBase(pathname, hostname), raw = pathname.slice(base.length) || "/",
    path = raw.length > 1 ? raw.replace(/\/+$/, "") : raw;
  if (path === "/") return null;
  if (path === "/patients")
    return new URLSearchParams(search).get("view") === "general" ? { kind: "general" } : { kind: "patients" };
  if (path === "/archive") return { kind: "archive" };
  if (path === "/settings") return { kind: "settings" };
  let match = /^\/patients\/([^/]+)\/(treatment-board|personal-belongings)$/.exec(path);
  if (match && id.test(decodeURIComponent(match[1])))
    return match[2] === "treatment-board"
      ? { kind: "patient-board", patientId: decodeURIComponent(match[1]) }
      : { kind: "belongings", patientId: decodeURIComponent(match[1]) };
  match = /^\/archive\/patients\/([^/]+)\/treatment-board$/.exec(path);
  if (match && id.test(decodeURIComponent(match[1])))
    return { kind: "archive-patient", patientId: decodeURIComponent(match[1]) };
  match = /^\/archive\/departments\/([^/]+)\/patients\/([^/]+)\/treatment-board$/.exec(path);
  if (match && id.test(decodeURIComponent(match[1])) && id.test(decodeURIComponent(match[2])))
    return { kind: "archive-patient", departmentId: decodeURIComponent(match[1]), patientId: decodeURIComponent(match[2]) };
  return { kind: "unknown", path };
}

export function routePath(route: Exclude<AppRoute, { kind: "unknown" }>): string {
  switch (route.kind) {
    case "patients": return "/patients";
    case "general": return "/patients?view=general";
    case "patient-board": return `/patients/${encodeURIComponent(route.patientId)}/treatment-board`;
    case "belongings": return `/patients/${encodeURIComponent(route.patientId)}/personal-belongings`;
    case "archive": return "/archive";
    case "archive-patient":
      return route.departmentId
        ? `/archive/departments/${encodeURIComponent(route.departmentId)}/patients/${encodeURIComponent(route.patientId)}/treatment-board`
        : `/archive/patients/${encodeURIComponent(route.patientId)}/treatment-board`;
    case "settings": return "/settings";
  }
}

export function routeHref(route: Exclude<AppRoute, { kind: "unknown" }>): string {
  return `${appBase()}${routePath(route)}`;
}

export function navigate(route: Exclude<AppRoute, { kind: "unknown" }>, replace = false) {
  const href = routeHref(route);
  history[replace ? "replaceState" : "pushState"]({}, "", href);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export function restoreGithubPagesRoute() {
  const url = new URL(location.href), restored = url.searchParams.get("__route");
  if (!restored || !restored.startsWith("/") || restored.startsWith("//")) return;
  url.searchParams.delete("__route");
  const suffix = url.searchParams.toString();
  history.replaceState({}, "", `${appBase()}${restored}${suffix ? `${restored.includes("?") ? "&" : "?"}${suffix}` : ""}`);
}
