/**
 * Purpose: how the admin panel's two route handlers answer (app/admin/auth/): JSON never cached, errors as
 *          `{ error: { code, message } }` like the read API's, and the refusals every handler shares before its own
 *          work: the panel off (503), a request from another origin (403), a body that is not JSON (400).
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import { NextResponse } from "next/server";

import { fromOwnOrigin } from "./session";
import type { AdminSettings } from "./settings";

export const reply = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });

export const failure = (status: number, code: string, message: string) => reply({ error: { code, message } }, status);

export const panelOff = () => failure(503, "admin_off", "The team panel is not configured on this server");

/** The settings when the request may change state (POST, DELETE): the panel is on and the page is the site's own. */
export function gate(request: Request, settings: AdminSettings | null): AdminSettings | NextResponse {
  if (!settings) return panelOff();
  if (!fromOwnOrigin(request, settings)) return failure(403, "cross_origin", "Only the site's own pages may sign in");
  return settings;
}

export async function jsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}
