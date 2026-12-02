export type AppRoute =
  | { kind: "home" }
  | { kind: "patients" }
  | { kind: "patient-board"; patientId: string }
  | { kind: "patient-belongings"; patientId: string }
  | { kind: "archive" }
  | { kind: "archive-board"; patientId: string; departmentId?: string }
  | { kind: "settings" }
  | { kind: "unknown"; path: string };

export const PENDING_ROUTE_KEY = "clevervet.mobile.test3.pending-route.v1";
export const ROUTE_EVENT = "clevervet.mobile.test3.route.v1";
const validId = (value: string) =>
  /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(value);

let basePath: string | null = null;
export function appBasePath() {
  if (basePath !== null) return basePath;
  const script = document.querySelector<HTMLScriptElement>(
      'script[type="module"][src]',
    ),
    pathname = script ? new URL(script.src, location.href).pathname : "";
  for (const marker of ["/assets/", "/src/"]) {
    const index = pathname.lastIndexOf(marker);
    if (index >= 0) return (basePath = `${pathname.slice(0, index) || ""}/`);
  }
  return (basePath = "/");
}

export function restorePendingRoute() {
  // Resolve the entry script while the address still points at the app root.
  appBasePath();
  try {
    const pending = sessionStorage.getItem(PENDING_ROUTE_KEY);
    sessionStorage.removeItem(PENDING_ROUTE_KEY);
    if (pending?.startsWith("/") && !pending.startsWith("//"))
      history.replaceState(null, "", pending);
  } catch {
    // Direct routing still works on hosts with a history fallback.
  }
}

function relativePath(pathname: string) {
  const base = appBasePath();
  if (base !== "/" && pathname.startsWith(base))
    return `/${pathname.slice(base.length)}`.replace(/\/$/, "") || "/";
  return pathname.replace(/\/$/, "") || "/";
}

function decoded(value: string) {
  try {
    const result = decodeURIComponent(value);
    return validId(result) ? result : null;
  } catch {
    return null;
  }
}

export function parseRoute(pathname = location.pathname): AppRoute {
  const path = relativePath(pathname);
  if (path === "/") return { kind: "home" };
  if (path === "/patients") return { kind: "patients" };
  if (path === "/archive") return { kind: "archive" };
  if (path === "/settings") return { kind: "settings" };
  let match = /^\/patients\/([^/]+)\/treatment-board$/.exec(path);
  if (match) {
    const patientId = decoded(match[1]);
    return patientId
      ? { kind: "patient-board", patientId }
      : { kind: "unknown", path };
  }
  match = /^\/patients\/([^/]+)\/personal-belongings$/.exec(path);
  if (match) {
    const patientId = decoded(match[1]);
    return patientId
      ? { kind: "patient-belongings", patientId }
      : { kind: "unknown", path };
  }
  match = /^\/archive\/patients\/([^/]+)\/treatment-board$/.exec(path);
  if (match) {
    const patientId = decoded(match[1]);
    return patientId
      ? { kind: "archive-board", patientId }
      : { kind: "unknown", path };
  }
  match =
    /^\/archive\/departments\/([^/]+)\/patients\/([^/]+)\/treatment-board$/.exec(
      path,
    );
  if (match) {
    const departmentId = decoded(match[1]),
      patientId = decoded(match[2]);
    return departmentId && patientId
      ? { kind: "archive-board", departmentId, patientId }
      : { kind: "unknown", path };
  }
  return { kind: "unknown", path };
}

export function routePath(route: Exclude<AppRoute, { kind: "unknown" }>) {
  switch (route.kind) {
    case "home":
      return "/";
    case "patients":
      return "/patients";
    case "patient-board":
      return `/patients/${encodeURIComponent(route.patientId)}/treatment-board`;
    case "patient-belongings":
      return `/patients/${encodeURIComponent(route.patientId)}/personal-belongings`;
    case "archive":
      return "/archive";
    case "archive-board":
      return route.departmentId
        ? `/archive/departments/${encodeURIComponent(route.departmentId)}/patients/${encodeURIComponent(route.patientId)}/treatment-board`
        : `/archive/patients/${encodeURIComponent(route.patientId)}/treatment-board`;
    case "settings":
      return "/settings";
  }
}

export function routeHref(route: Exclude<AppRoute, { kind: "unknown" }>) {
  const base = appBasePath().replace(/\/$/, ""),
    path = routePath(route);
  return `${base}${path}` || "/";
}

export function navigate(
  route: Exclude<AppRoute, { kind: "unknown" }>,
  replace = false,
) {
  history[replace ? "replaceState" : "pushState"](null, "", routeHref(route));
  window.dispatchEvent(new Event(ROUTE_EVENT));
}
