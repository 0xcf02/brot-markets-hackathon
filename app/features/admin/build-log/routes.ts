/**
 * Purpose: what the route /admin/build-log-api/weeks hands to handlers.ts at request time: this process's settings, the
 *          session the request's cookie opens (guard.ts), the signed-in wallet's role and the store. Server only.
 * Version: 0.1.0
 * Sprint:  the build log (outside the roadmap; asked by Lucas on 2026-11-06)
 */
import "server-only";

import { getAdminSession, roleOf } from "../access/guard";
import { adminSettings } from "../access/settings";
import type { BuildLogDeps } from "./handlers";
import { saveWeek } from "./store";

export const ROUTE_DEPS: BuildLogDeps = {
  settings: adminSettings,
  session: getAdminSession,
  roleOf,
  save: (week) => saveWeek(week),
};
