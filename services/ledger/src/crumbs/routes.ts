/**
 * Purpose: the Crumbs routes of the ledger service (V5-PROGRAM-SPEC 1.0 §9.3; flows §3.10; Sprint 32), POST and JSON
 *          only, on its loopback port (the read API and the site carry them to the owner at Sprint 34's cutover, not
 *          before): `/v1/crumbs/challenge` issues the text a wallet signs (crumbs/challenges.ts); `/v1/crumbs/balance`
 *          answers a wallet's Crumbs only to that wallet, once its signed answer verifies; `/v1/crumbs/redeem` queues a
 *          redemption its owner signed, when the balance holds it (crumbs/redeem.ts). Each request is limited per
 *          client first (the read API names it in `x-brot-client`; past `MAX_CLIENTS`, new names share one bucket),
 *          before its body is read or checked; only an answer that verified then spends the route's shared budget and
 *          its wallet's (crumbs/rules.ts; the second review: garbage can no longer lock owners out). A body over 4 KB
 *          is refused by its declared length and by what arrives (the server caps every body at 8 KB, server.ts), and
 *          a field too many or a malformed one is refused. A failed proof is told only as `not_verified`, never why,
 *          and no answer, log or error carries another wallet's balance or any balance before its owner proved
 *          itself; nothing here logs. A read checks only the wallet's own campaigns for a gap (statements/facts.ts's
 *          `walletAsOf`), all of it in one read transaction of the indexer's file, and the config's price limits are
 *          looked up at most once a minute.
 * Version: 0.2.0 (the second review: the shared budgets spent by verified answers only; 0.1.0, limits per client)
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */
import { CrumbsChallengeRequestSchema, CrumbsSignedSchema } from "@brot/sdk/schemas";
import type { z } from "zod";

import { settledAt } from "../prices/frozen";
import type { ValuationParams } from "../prices/valuation";
import type { Store } from "../store";
import { priceLimitsOf, walletAsOf, type IndexerFile } from "../statements/facts";
import { accrualOf, balanceOf, redeemedOf } from "./accrual";
import { createChallenges, createLimiter, NotVerified, type Purpose } from "./challenges";
import { recordRedemption } from "./redeem";
import { LIMITS, MAX_CLIENTS } from "./rules";

export type CrumbsDeps = { indexer: IndexerFile; prices: Store; crumbs: Store; cluster: string; now: () => number };

export const MAX_BODY = 4_096;
const LIMITS_SECONDS = 60;
const CLIENT = /^[A-Za-z0-9_-]{8,64}$/;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
const fail = (status: number, code: string, message: string) => json({ error: { code, message } }, status);
const NOT_VERIFIED = () => fail(401, "not_verified", "The signed message does not verify: ask for a new one");
const BUSY = () => fail(429, "rate_limited", "Too many requests: try again later");
const TOO_LARGE = () => fail(413, "too_large", "At most 4 KB");

/** The body as JSON under its size limit, parsed by `schema`; "large" past the limit, null for anything else. */
async function bodyOf<T>(request: Request, schema: z.ZodType<T>): Promise<T | null | "large"> {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return "large";
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY) return "large";
  try {
    const parsed = schema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function createCrumbsRoutes(d: CrumbsDeps) {
  const challenges = createChallenges({ cluster: d.cluster, now: d.now });
  const clients = createLimiter(d.now, { maxKeys: MAX_CLIENTS, overflow: "overflow" });
  const limiter = createLimiter(d.now);

  /** The challenge a signed answer meets, then the route's and the wallet's limits; a Response when it does not. */
  async function verified(request: Request, purpose: Purpose) {
    const signed = await bodyOf(request, CrumbsSignedSchema);
    if (signed === "large") return TOO_LARGE();
    if (signed === null) return fail(400, "bad_request", "{ message, signature }, nothing else");
    try {
      const c = await challenges.answer(signed.message, signed.signature, purpose);
      // Only a verified answer spends the shared budget and the wallet's (the second review): garbage, a forged or
      // replayed text and a bad signature are refused before either, so no one can spend the owners' budget.
      if (!limiter.take(`${purpose}:all`, LIMITS[purpose].total!)) return BUSY();
      if (!limiter.take(`${purpose}:${c.wallet}`, LIMITS[purpose].perWallet!)) return BUSY();
      return { c, signature: signed.signature };
    } catch (caught) {
      if (caught instanceof NotVerified) return NOT_VERIFIED();
      throw caught;
    }
  }

  // The config's price limits change rarely and their lookup scans the events: read again at most once a minute.
  let limits: { at: number; params: ValuationParams } | null = null;
  /** The wallet's earned Crumbs and the file's place, read in one transaction of the indexer's file. */
  const counted = (wallet: string) =>
    d.indexer.db.transaction(() => {
      const asOf = walletAsOf(d.indexer, wallet);
      if (limits === null || d.now() - limits.at >= LIMITS_SECONDS)
        limits = { at: d.now(), params: settledAt(priceLimitsOf(d.indexer, asOf), asOf.chainTime) };
      return { asOf, rows: accrualOf(d.indexer, d.prices, limits.params, wallet) };
    })();

  return async function handle(request: Request, url: URL): Promise<Response> {
    try {
      if (request.method !== "POST") return fail(405, "method_not_allowed", "POST only");
      const given = request.headers.get("x-brot-client") ?? "";
      const client = CLIENT.test(given) ? given : "loopback";
      const route = url.pathname.slice("/v1/crumbs/".length);
      if (route !== "challenge" && route !== "balance" && route !== "redeem")
        return fail(404, "not_found", "No such route");
      if (!clients.take(`${route}:${client}`, LIMITS[route].perClient)) return BUSY();
      if (route === "challenge") {
        const ask = await bodyOf(request, CrumbsChallengeRequestSchema);
        if (ask === "large") return TOO_LARGE();
        if (ask === null) return fail(400, "bad_request", "{ purpose, wallet[, crumbs] }, nothing else");
        try {
          const c = challenges.issue(ask.wallet, ask.purpose, ask.purpose === "redeem" ? ask.crumbs : null);
          return json({ message: c.message, expires_at: String(c.expiresAt) });
        } catch (caught) {
          if (caught instanceof RangeError) return fail(400, "bad_request", caught.message);
          throw caught;
        }
      }
      const v = await verified(request, route);
      if (v instanceof Response) return v;
      const { asOf, rows } = counted(v.c.wallet);
      if (route === "balance") {
        const b = balanceOf(rows, redeemedOf(d.crumbs, v.c.wallet));
        return json({
          ...{ wallet: v.c.wallet, crumbs: b.balance.toString(), earned: b.earned.toString() },
          ...{ redeemed: b.redeemed.toString(), pending: b.pending, as_of_slot: asOf.slot.toString() },
        });
      }
      const id = recordRedemption(d.crumbs, v.c, v.signature, balanceOf(rows, 0n).earned, d.now());
      return json({ redemption: id, wallet: v.c.wallet, crumbs: String(v.c.crumbs), state: "queued" });
    } catch (caught) {
      const name = caught instanceof Error ? caught.name : "";
      if (name === "NotComplete") return fail(503, "not_ready", "The ledger cannot count Crumbs right now");
      if (name === "NotEnoughCrumbs") return fail(409, "not_enough", "Not enough Crumbs for this redemption");
      return fail(500, "internal", "The ledger could not answer");
    }
  };
}
