// Keep React, application initialization and CSS behind a catchable dynamic import.
import { startApplication } from "./startup";
import { restorePendingRoute } from "./routes";
restorePendingRoute();
startApplication(() => import("./main"));
