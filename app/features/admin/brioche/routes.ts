/**
 * Purpose: what the route under /admin/brioche/api/ hands to relay.ts at request time: this process's settings and
 *          the session the request's cookie opens (the AdminGuard's own read). Server only.
 * Version: 0.1.0
 * Sprint:  Brioche Q1, 2026-11-01
 */
import "server-only";

import { getAdminSession } from "../access/guard";
import { adminSettings } from "../access/settings";
import type { RelayDeps } from "./relay";

export const RELAY_DEPS: RelayDeps = { settings: adminSettings, session: getAdminSession };
