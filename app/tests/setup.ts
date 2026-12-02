import { afterEach } from "vitest";

afterEach(() => {
  if (typeof history !== "undefined") history.replaceState(null, "", "/");
});
