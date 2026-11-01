/**
 * Purpose: POST /admin/ledger/<path>, the panel's one way to the ledger's registries (Sprint 33), as the route runs it,
 *          without Next: refused, in this order, when the panel is off (503), the request comes from another origin
 *          (403), no team wallet is signed in (401), the ledger is not configured (503), the path is not one of the
 *          six (404), the session wallet has sent more than 30 in a minute (429 [PROP]), the body is not JSON under
 *          4 KB (400), or a signed body names another wallet than the session's (403: a team member signs with the
 *          wallet it signed in with, so a session never carries another key's record); then forwarded to the ledger,
 *          which checks the signature and the signer's place on LEDGER_RECORD_SIGNERS itself, and refuses any write
 *          without it. The six: a record's draft (no signature: the text to sign), a signed record, a request's text,
 *          a subject's private fields by a signed request, and the voucher batch's lines (the voucher authority's
 *          signed request; the ledger checks that wallet), and since Sprint 38 an API key's signed act (issue, rotate,
 *          revoke: the wallet on the text's second line, features/admin/keys/). The ledger's refusal keeps its status
 *          and sentence. Since the fix round the limiter's map is pruned each minute and capped; since the CI fix a
 *          limiter is an object (`createLedgerLimiter`), the process's shared by every request, a test's own per case.
 *          A failed forward logs its reason and status only, never a body, a wallet or a token.
 * Version: 0.3.0 (Sprint 38: the six paths, the keys' acts; 0.2.1, the CI fix: an injectable limiter)
 * Sprint:  33 (the team panel for v5); 38
 */
import { NextResponse } from "next/server";
import { z } from "zod";

import { reply } from "../access/respond";
import { fromOwnOrigin, type AdminSession } from "../access/session";
import type { AdminSettings } from "../access/settings";
import { callPrivate } from "./private";

export type LedgerDeps = {
  settings: () => AdminSettings | null;
  session: () => Promise<AdminSession | null>;
  now?: () => number;
  fetcher?: typeof fetch;
  /** The per-wallet limiter; the process's own when absent. A test gives each case a fresh one (CI fix). */
  limiter?: LedgerLimiter;
};

const PATHS = [
  /^records\/(bd|sponsors|levain)\/draft$/,
  /^records\/(bd|sponsors|levain)$/,
  /^requests$/,
  /^private\/(bd|sponsors|levain)$/,
  /^vouchers\/batch$/,
  /^keys\/(issue|rotate|revoke)$/, // Sprint 38: an API key's signed act (features/admin/keys/), the wallet on line 2
];
const MAX_BODY = 4_096;
/** Each session wallet's requests to the ledger: at most this many a minute [PROP]. */
export const LEDGER_PER_MINUTE = 30;

const refuse = (status: number, code: string, message: string) => reply({ error: { code, message } }, status);

/** The session wallets the limiter keeps at most (the fix round) [PROP]; the team's list is far shorter. */
export const LEDGER_HIT_KEYS = 1_000;

export type LedgerLimiter = { take(wallet: string, now: number): boolean; size(): number };

/** A per-wallet limiter of its own: its map pruned each minute and capped (the fix round). */
export function createLedgerLimiter(): LedgerLimiter {
  const hits = new Map<string, number[]>();
  let sweptAt = 0;
  return {
    /** One more request of `wallet` at `now` fits the minute's limit, and is counted; false when it does not. */
    take(wallet, now) {
      if (now - sweptAt >= 60 || now < sweptAt) {
        // Every wallet whose last request is a minute old leaves the map; a clock set back sweeps too.
        for (const [w, times] of hits) if ((times.at(-1) ?? 0) <= now - 60 || (times.at(-1) ?? 0) > now) hits.delete(w);
        sweptAt = now;
      }
      if (!hits.has(wallet) && hits.size >= LEDGER_HIT_KEYS) return false;
      const recent = (hits.get(wallet) ?? []).filter((t) => t > now - 60);
      if (recent.length >= LEDGER_PER_MINUTE) return (hits.set(wallet, recent), false);
      hits.set(wallet, [...recent, now]);
      return true;
    },
    size: () => hits.size,
  };
}

/** The process's limiter, which every request of the site's server shares. */
const processLimiter = createLedgerLimiter();

/** The wallet a signed body names: a record's `signer`, a request's second line, a request ask's `wallet`. */
function namedWallet(path: string, body: Record<string, unknown>): string | null {
  if (path.endsWith("/draft")) return null;
  if (path.startsWith("records/")) return typeof body.signer === "string" ? body.signer : "";
  if (path === "requests") return typeof body.wallet === "string" ? body.wallet : "";
  return typeof body.message === "string" ? (body.message.split("\n")[1] ?? "") : "";
}

export async function handleLedger(request: Request, path: string, deps: LedgerDeps): Promise<NextResponse> {
  const settings = deps.settings();
  if (!settings) return refuse(503, "admin_off", "The team panel is not configured on this server");
  if (!fromOwnOrigin(request, settings)) return refuse(403, "cross_origin", "Only the panel's own pages may write");
  const session = await deps.session();
  if (!session) return refuse(401, "signed_out", "Your team session ended: sign in again");
  if (!settings.ledger) return refuse(503, "ledger_off", "The ledger is not configured on this server");
  if (!PATHS.some((p) => p.test(path))) return refuse(404, "not_found", "No such ledger route");
  const now = (deps.now ?? (() => Math.floor(Date.now() / 1_000)))();
  if (!(deps.limiter ?? processLimiter).take(session.wallet, now))
    return refuse(429, "rate_limited", "Too many ledger requests: wait a minute");
  const text = await request.text().catch(() => "");
  if (new TextEncoder().encode(text).length > MAX_BODY) return refuse(400, "invalid", "At most 4 KB");
  let body: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
    body = parsed as Record<string, unknown>;
  } catch {
    return refuse(400, "invalid", "The body is not a JSON object");
  }
  const named = namedWallet(path, body);
  if (named !== null && named !== session.wallet)
    return refuse(403, "other_wallet", "Sign with the team wallet you signed in with");
  const result = await callPrivate(
    settings.ledger,
    `/internal/v1/panel/${path}`,
    z.unknown(),
    { method: "POST", body },
    deps.fetcher,
  );
  if (result.ok) return reply(result.data);
  if (result.reason === "rejected")
    return refuse(result.status ?? 400, "ledger_refused", result.message ?? "The ledger refused it");
  console.warn(`admin: the ledger's panel route failed (${result.reason}, ${result.status ?? "no answer"})`);
  return refuse(502, `ledger_${result.reason}`, "The ledger did not answer as expected");
}
