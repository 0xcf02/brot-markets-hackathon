/**
 * Purpose: what the routes under /admin/pretzel-api/ hand to handlers.ts at request time: this process's settings, the
 *          session the cookie opens and the signed-in wallet's role (writes.ts holds each write's spec). Server only.
 * Version: 0.1.0
 * Sprint:  Pretzel F1 (2026-11-01)
 */
import "server-only";

import { getAdminSession, roleOf } from "../access/guard";
import { adminSettings } from "../access/settings";
import type { RouteDeps } from "./handlers";

export { WRITES } from "./writes";

export const ROUTE_DEPS: RouteDeps = { settings: adminSettings, session: getAdminSession, roleOf };
