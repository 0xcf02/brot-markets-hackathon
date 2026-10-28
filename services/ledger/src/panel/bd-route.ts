/**
 * Purpose: a BD's own statement (Sprint 33's two-users rule: "a BD cannot read another BD's statement"; Sprint 32's
 *          privacy review: each BD gets its own detail only), POST and JSON on the ledger's loopback port, under
 *          `/v1/bd/` (the read API and the site carry it to the BD later, as the Crumbs routes, not before):
 *          `challenge` writes the text a BD's wallet signs (panel/request.ts, purpose `bd.statement`, its BD id as the
 *          subject), and `statement` answers, once that text verifies, only when the signing wallet is the payout
 *          wallet the BD registry holds for that BD now; it answers bd/statement.ts's `forBd` cut of the statement,
 *          never another BD's line, wallet or commission. A request is limited per client first (`x-brot-client`, as
 *          the Crumbs routes), then, once verified, per wallet and in total. A failed proof is told only as
 *          `not_verified`, a wallet that is not that BD's as `not_this_bd`; nothing logs. Off without the indexer's
 *          file.
 *          Since the fix round: the payout wallet in force now, a global limit on signature checks, capped keys.
 * Version: 0.2.0 (the fix round)
 * Sprint:  33 (the team panel for v5)
 */
import { isAddress } from "@solana/kit";
import { z } from "zod";

import { createLimiter } from "../crumbs/challenges";
import { BD_ID, bdRegistryOf, walletAt } from "../bd/registry";
import { BUSY, bodyOf, fail, json, LIMITER_KEYS, PANEL_LIMITS, TOO_LARGE } from "./http";
import { createRequestVerifier, issueRequest, RequestRefused } from "./request";
import { bdOwnStatement, type StatementInputs } from "./statements";

export const BD_PREFIX = "/v1/bd/";
const CLIENT = /^[A-Za-z0-9_-]{8,64}$/;
const Ask = z.object({ wallet: z.string().refine(isAddress, "an address"), bd: z.string().regex(BD_ID) }).strict();
const Answer = z.object({ message: z.string().max(2_000), signature: z.string().max(100) }).strict();

export function createBdRoutes(d: { statements: StatementInputs | null; now: () => number }) {
  const limiter = createLimiter(d.now, LIMITER_KEYS);
  const verify = createRequestVerifier(d.now);
  return async function handle(request: Request, url: URL): Promise<Response> {
    try {
      if (d.statements === null) return fail(404, "not_found", "No such route");
      if (request.method !== "POST") return fail(405, "method_not_allowed", "POST only");
      const given = request.headers.get("x-brot-client") ?? "";
      const client = CLIENT.test(given) ? given : "loopback";
      const route = url.pathname.slice(BD_PREFIX.length);
      if (route !== "challenge" && route !== "statement") return fail(404, "not_found", "No such route");
      if (!limiter.take(`${route}:${client}`, PANEL_LIMITS.bdClient)) return BUSY();
      if (route === "challenge") {
        const ask = await bodyOf(request, Ask);
        if (ask === "large") return TOO_LARGE();
        if (ask === null) return fail(400, "bad_request", "{ wallet, bd }, nothing else");
        const message = issueRequest(
          { purpose: "bd.statement", wallet: ask.wallet, domain: "bd", subject: ask.bd, payload: {} },
          d.now(),
        );
        return json({ message });
      }
      const answer = await bodyOf(request, Answer);
      if (answer === "large") return TOO_LARGE();
      if (answer === null) return fail(400, "bad_request", "{ message, signature }, nothing else");
      if (!limiter.take("verify:all", PANEL_LIMITS.verifyAll)) return BUSY();
      const r = await verify(answer, { purpose: "bd.statement", domain: "bd" });
      const keys = [
        { key: `wallet:${r.wallet}`, limit: PANEL_LIMITS.bdWallet },
        { key: "all", limit: PANEL_LIMITS.bdTotal },
      ];
      if (!keys.every((k) => limiter.room(k.key, k.limit))) return BUSY();
      for (const k of keys) limiter.take(k.key, k.limit);
      const bd = bdRegistryOf(d.statements.bd).bds.get(r.subject);
      // The wallet in force for the BD now (a change counts from its effective time, the fix round), as an admin
      // entered it: never a wallet the request names.
      if (bd === undefined || walletAt(bd, d.now()) !== r.wallet)
        return fail(403, "not_this_bd", "This wallet is not that BD's payout wallet");
      const own = bdOwnStatement(d.statements, r.subject);
      return own === null ? fail(503, "not_ready", "The ledger cannot compute statements right now") : json(own);
    } catch (caught) {
      if (caught instanceof RequestRefused) return fail(401, "not_verified", "The signed message does not verify");
      return fail(500, "internal", "The ledger could not answer");
    }
  };
}
