/**
 * Purpose: POST /admin/build-log-api/weeks, saving one week of the build log. Refused, in this order, when the panel is
 *          off (503), the request comes from another origin than ADMIN_ORIGIN (403), no team wallet is signed in (401),
 *          or the body does not match WeekInput (400, with the field); then stored with the time and the partner's
 *          role (never a name), replacing a week with the same number. A log that cannot be stored is a 503 in words.
 *          Errors are `{ error: { code, message, field? } }`, never cached. Pure of Next's request scope: the route
 *          passes in the settings, the session and the store.
 * Version: 0.1.0
 * Sprint:  the build log (outside the roadmap; asked by Lucas on 2026-11-06)
 */
import type { NextResponse } from "next/server";

import { jsonBody, reply } from "../access/respond";
import { fromOwnOrigin, type AdminSession } from "../access/session";
import type { AdminSettings } from "../access/settings";
import { REFUSALS } from "./copy";
import { WeekInput, type StoredWeek } from "./schemas";
import type { LogRead } from "./store";

export type BuildLogDeps = {
  settings: () => AdminSettings | null;
  session: () => Promise<AdminSession | null>;
  roleOf: (wallet: string) => string | null;
  save: (week: StoredWeek) => Promise<LogRead>;
  now?: () => Date;
};

const refuse = (status: number, code: keyof typeof REFUSALS, field?: string) =>
  reply({ error: { code, message: REFUSALS[code], ...(field ? { field } : {}) } }, status);

/** The partner as the log records them: the role, else the wallet's first and last four characters. */
export const savedByOf = (wallet: string, role: string | null) => role ?? `${wallet.slice(0, 4)}…${wallet.slice(-4)}`;

export async function handleSaveWeek(request: Request, deps: BuildLogDeps): Promise<NextResponse> {
  const settings = deps.settings();
  if (!settings) return refuse(503, "admin_off");
  if (!fromOwnOrigin(request, settings)) return refuse(403, "cross_origin");
  const session = await deps.session();
  if (!session) return refuse(401, "signed_out");
  const parsed = WeekInput.safeParse(await jsonBody(request));
  if (!parsed.success) return refuse(400, "invalid", parsed.error.issues[0]?.path.join(".") || undefined);
  const week: StoredWeek = {
    ...parsed.data,
    savedAt: (deps.now?.() ?? new Date()).toISOString(),
    savedBy: savedByOf(session.wallet, deps.roleOf(session.wallet)),
  };
  let saved: LogRead;
  try {
    saved = await deps.save(week);
  } catch (error) {
    console.warn(`admin: the build log was not saved (${error instanceof Error ? error.name : "Error"})`);
    return refuse(503, "store_down");
  }
  if (!saved.ok) return refuse(503, saved.reason === "not_configured" ? "store_off" : "store_down");
  return reply({ week });
}
