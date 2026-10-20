/**
 * Purpose: POST /admin/auth/challenge, the first half of the team's sign-in: `{ "wallet": "<base58>" }` from the
 *          site's own page, for a wallet on the team's list, answers the message to sign and its expiry, and sets the
 *          sealed challenge as an HttpOnly cookie for five minutes (features/admin/access/sign-in.ts).
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import { NextResponse } from "next/server";

import { failure, gate, jsonBody, reply } from "@/features/admin/access/respond";
import { cookieNames, cookieOptions } from "@/features/admin/access/session";
import { adminSettings, nowSeconds } from "@/features/admin/access/settings";
import { issueChallenge } from "@/features/admin/access/sign-in";
import { CHALLENGE_SECONDS } from "@/features/admin/access/token";

export async function POST(request: Request) {
  const settings = gate(request, adminSettings());
  if (settings instanceof NextResponse) return settings;
  const body = (await jsonBody(request)) as { wallet?: unknown } | null;
  const challenge = issueChallenge(settings, body?.wallet, nowSeconds());
  if (!challenge.ok) return failure(challenge.status, challenge.code, challenge.message);
  const response = reply({ message: challenge.message, expires_at: String(challenge.expiresAt) });
  response.cookies.set(
    cookieNames(settings).challenge,
    challenge.token,
    cookieOptions(settings, "challenge", CHALLENGE_SECONDS),
  );
  return response;
}
