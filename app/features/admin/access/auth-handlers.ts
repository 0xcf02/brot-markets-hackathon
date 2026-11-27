/**
 * Purpose: the two POSTs of the team's sign-in (app/admin/auth/), pure of Next's request scope so they are tested
 *          without a server: POST /admin/auth/challenge answers a team wallet's challenge, and POST /admin/auth/session
 *          turns its signature into a session of eight hours (sign-in.ts). Both refuse, in this order: too many attempts
 *          (429 with Retry-After, per client and in all, rate-limit.ts), the panel off (503), another origin (403), a
 *          body over 4 KB (413, before it is read, body.ts), then the sign-in's own refusals. proxy.ts leaves these two
 *          routes out of its matcher, so Next never buffers their bodies (up to proxyClientMaxBodySize, 26 MB) before
 *          these checks run.
 * Version: 0.1.0
 * Sprint:  security hardening, 2026-11-17
 */
import { NextResponse } from "next/server";

import { cappedJson, SIGN_IN_BODY_MAX } from "./body";
import { clientOf } from "./client-ip";
import type { Limiter } from "./rate-limit";
import { failure, gate, reply } from "./respond";
import { cookieNames, cookieOptions } from "./session";
import type { AdminSettings } from "./settings";
import { completeSignIn, issueChallenge } from "./sign-in";
import { CHALLENGE_SECONDS, SESSION_SECONDS } from "./token";

export type SignInDeps = {
  settings: () => AdminSettings | null;
  limiter: Limiter;
  /** Unix milliseconds. */
  now?: () => number;
  /** The team's list; the build's when absent (tests pass their own). */
  list?: readonly string[];
};

/** The 429 when this request is over a limit; null when it may go on. */
function overLimit(request: Request, deps: SignInDeps, now: number): NextResponse | null {
  const verdict = deps.limiter.take(clientOf(request), now);
  if (verdict.ok) return null;
  const wait = verdict.retryAfterSeconds;
  const response = failure(429, "rate_limited", `Too many sign-in attempts: try again in ${wait} seconds`);
  response.headers.set("retry-after", String(wait));
  return response;
}

const tooLarge = () => failure(413, "body_too_large", `The request body is larger than ${SIGN_IN_BODY_MAX} bytes`);

/** The settings and the body, or the refusal that comes first. */
async function admitted(request: Request, deps: SignInDeps, now: number) {
  const refused = overLimit(request, deps, now);
  if (refused) return refused;
  const settings = gate(request, deps.settings());
  if (settings instanceof NextResponse) return settings;
  const body = await cappedJson(request);
  if (!body.ok) return tooLarge();
  return { settings, body: body.value };
}

export async function handleChallenge(request: Request, deps: SignInDeps): Promise<NextResponse> {
  const now = (deps.now ?? Date.now)();
  const ok = await admitted(request, deps, now);
  if (ok instanceof NextResponse) return ok;
  const wallet = (ok.body as { wallet?: unknown } | null)?.wallet;
  const challenge = issueChallenge(ok.settings, wallet, Math.floor(now / 1_000), deps.list);
  if (!challenge.ok) return failure(challenge.status, challenge.code, challenge.message);
  const response = reply({ message: challenge.message, expires_at: String(challenge.expiresAt) });
  response.cookies.set(
    cookieNames(ok.settings).challenge,
    challenge.token,
    cookieOptions(ok.settings, "challenge", CHALLENGE_SECONDS),
  );
  return response;
}

/** `challenge` reads the request's challenge cookie by its name (next/headers' cookies() in the route). */
export async function handleSession(
  request: Request,
  deps: SignInDeps & { challenge: (name: string) => Promise<string | undefined> },
): Promise<NextResponse> {
  const now = (deps.now ?? Date.now)();
  const ok = await admitted(request, deps, now);
  if (ok instanceof NextResponse) return ok;
  const names = cookieNames(ok.settings);
  const token = await deps.challenge(names.challenge);
  const done = completeSignIn(ok.settings, token, ok.body, Math.floor(now / 1_000), deps.list);
  if (!done.ok) return failure(done.status, done.code, done.message);
  const response = reply({ wallet: done.wallet, expires_at: String(done.expiresAt) });
  response.cookies.set(names.session, done.token, cookieOptions(ok.settings, "session", SESSION_SECONDS));
  response.cookies.set(names.challenge, "", cookieOptions(ok.settings, "challenge", 0));
  return response;
}
