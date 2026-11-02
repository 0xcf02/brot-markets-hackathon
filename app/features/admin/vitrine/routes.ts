/**
 * Purpose: what the routes under /admin/vitrine-api/ hand to handlers.ts at request time: this process's settings,
 *          the session the request's cookie opens (guard.ts) and the signed-in wallet's role. Server only.
 * Version: 0.1.0
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02)
 */
import "server-only";

import { getAdminSession, roleOf } from "../access/guard";
import { adminSettings } from "../access/settings";
import type { RouteDeps } from "./handlers";

export const ROUTE_DEPS: RouteDeps = { settings: adminSettings, session: getAdminSession, roleOf };
