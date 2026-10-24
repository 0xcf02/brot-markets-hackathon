/**
 * Purpose: /admin/auth/session, the team's session: GET says which team wallet is signed in (401 when none); POST
 *          `{ "signature": "<base64>" }`, the wallet's signature of the challenge's message, opens a session of eight
 *          hours as an HttpOnly cookie and spends the challenge; DELETE signs out. POST and DELETE only from the site's
 *          own origin (features/admin/access/sign-in.ts, session.ts).
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import { NextResponse } from "next/server";
import { cookies } from "next/headers";

import { failure, gate, jsonBody, panelOff, reply } from "@/features/admin/access/respond";
import { cookieNames, cookieOptions, readSession } from "@/features/admin/access/session";
import { adminSettings, nowSeconds } from "@/features/admin/access/settings";
import { completeSignIn } from "@/features/admin/access/sign-in";
import { SESSION_SECONDS } from "@/features/admin/access/token";

export async function GET() {
  const settings = adminSettings();
  if (!settings) return panelOff();
  const jar = await cookies();
  const session = readSession(jar.get(cookieNames(settings).session)?.value, settings, nowSeconds());
  if (!session) return failure(401, "signed_out", "No team wallet is signed in");
  return reply({ wallet: session.wallet, expires_at: String(session.expiresAt) });
}

export async function POST(request: Request) {
  const settings = gate(request, adminSettings());
  if (settings instanceof NextResponse) return settings;
  const names = cookieNames(settings);
  const jar = await cookies();
  const done = completeSignIn(settings, jar.get(names.challenge)?.value, await jsonBody(request), nowSeconds());
  if (!done.ok) return failure(done.status, done.code, done.message);
  const response = reply({ wallet: done.wallet, expires_at: String(done.expiresAt) });
  response.cookies.set(names.session, done.token, cookieOptions(settings, "session", SESSION_SECONDS));
  response.cookies.set(names.challenge, "", cookieOptions(settings, "challenge", 0));
  return response;
}

export async function DELETE(request: Request) {
  const settings = gate(request, adminSettings());
  if (settings instanceof NextResponse) return settings;
  const response = new NextResponse(null, { status: 204, headers: { "cache-control": "no-store" } });
  response.cookies.set(cookieNames(settings).session, "", cookieOptions(settings, "session", 0));
  return response;
}
