/**
 * Purpose: POST /admin/auth/challenge, the first half of the team's sign-in: `{ "wallet": "<base58>" }` from the
 *          site's own page, for a wallet on the team's list, answers the message to sign and its expiry, and sets the
 *          sealed challenge as an HttpOnly cookie for five minutes (features/admin/access/sign-in.ts). Since the
 *          security hardening, limited per client and in all, and a body over 4 KB refused before it is read
 *          (features/admin/access/auth-handlers.ts).
 * Version: 0.2.0 (the rate limit and the body ceiling)
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19); security hardening, 2026-11-17
 */
import { handleChallenge } from "@/features/admin/access/auth-handlers";
import { SIGN_IN_LIMITS } from "@/features/admin/access/rate-limit";
import { adminSettings } from "@/features/admin/access/settings";

export async function POST(request: Request) {
  return handleChallenge(request, { settings: adminSettings, limiter: SIGN_IN_LIMITS.challenge });
}
