/**
 * Purpose: the team panel's routes on the ledger's loopback port (Sprint 33), under `/internal/v1/panel/`, each behind
 *          the team's token (LEDGER_PANEL_TOKEN, compared in constant time; off when none is set), which only the
 *          site's server holds: GET `overview` (panel/overview.ts with the statements of panel/statements.ts); POST
 *          `records/<domain>/draft` (the exact text of the next record, panel/writes.ts), `records/<domain>` (a signed
 *          record, appended through its registry's checks), `requests` (the text of a signed request,
 *          panel/request.ts), `private/<domain>` (a subject's private fields, by a signed request) and
 *          `vouchers/batch` (the open voucher batch's lines, only for a request the voucher authority signed, so the
 *          bakers' amounts, which tell their Crumbs, reach only the wallet that loads them). Every write and signed
 *          read refuses a request without a signature by a wallet of LEDGER_RECORD_SIGNERS (or the voucher authority),
 *          and is rate-limited per signer and in total; a refusal says why the record was refused, never a stack.
 *          Logs nothing. Since the fix round: the panel's own token (LEDGER_PANEL_TOKEN); the overview cut by the
 *          signed-in wallet's role (`?as=`, panel/views.ts); a global limit on signature checks; and each voucher line
 *          marked when the indexer already holds its load (panel/voucher-lines.ts).
 * Version: 0.2.0 (the fix round)
 * Sprint:  33 (the team panel for v5)
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { isAddress } from "@solana/kit";
import { z } from "zod";

import { createLimiter } from "../crumbs/challenges";
import { PrivateRefused } from "../bd/private";
import { RecordRefused } from "../records";
import type { Store } from "../store";
import { BUSY, bodyOf, fail, json, LIMITER_KEYS, PANEL_LIMITS, TOO_LARGE } from "./http";
import { panelOverview, type PayoutFiles } from "./overview";
import { createRequestVerifier, issueRequest, RequestRefused, type Purpose } from "./request";
import { teamStatements, type StatementInputs } from "./statements";
import { roleOf, viewFor } from "./views";
import { openVoucherLines } from "./voucher-lines";
import { draftRecord, isRegistryDomain, writePrivate, writeRecord, type Registries } from "./writes";

export type PanelDeps = {
  token: string | null;
  files: Registries;
  payouts: PayoutFiles;
  crumbs: Store | null;
  statements: StatementInputs | null;
  signers: readonly string[];
  voucherAuthority: string | null;
  now: () => number;
};

export const PANEL_PREFIX = "/internal/v1/panel/";
const Address = z.string().min(32).max(44);
const Draft = z.object({ kind: z.string().max(32), subject: z.string().max(24), body: z.unknown() }).strict();
const Signed = z.object({ message: z.string().max(3_000), signer: Address, signature: z.string().max(100) }).strict();
const Answer = z.object({ message: z.string().max(3_000), signature: z.string().max(100) }).strict();
const Ask = z
  .object({
    purpose: z.enum(["private.set", "vouchers.read"]),
    wallet: Address,
    domain: z.string().max(16),
    subject: z.string().max(24),
    payload: z.unknown(),
  })
  .strict();

const digest = (text: string) => createHash("sha256").update(text).digest();
const bearer = (header: string | null, token: string) => {
  const given = /^Bearer (\S+)$/.exec(header ?? "")?.[1];
  return given !== undefined && timingSafeEqual(digest(given), digest(token));
};

export function createPanelRoutes(d: PanelDeps) {
  const limiter = createLimiter(d.now, LIMITER_KEYS);
  const verify = createRequestVerifier(d.now);
  /** Counts one write by `signer` against its own limit and the total; false when either is full. */
  const take = (signer: string) =>
    limiter.room(`signer:${signer}`, PANEL_LIMITS.perSigner) &&
    limiter.room("writes", PANEL_LIMITS.writes) &&
    limiter.take(`signer:${signer}`, PANEL_LIMITS.perSigner) &&
    limiter.take("writes", PANEL_LIMITS.writes);

  async function route(request: Request, path: string): Promise<Response> {
    if (path === "overview" && request.method === "GET") {
      if (!limiter.take("read:overview", PANEL_LIMITS.read)) return BUSY();
      // The signed-in wallet the site's server names; its role is the ledger's own settings' (panel/views.ts).
      const as = new URL(request.url).searchParams.get("as") ?? "";
      if (!isAddress(as)) return fail(400, "bad_parameter", "as=<the signed-in wallet>");
      const now = d.now();
      const overview = {
        ...panelOverview({ files: d.files, payouts: d.payouts, crumbs: d.crumbs, now }),
        statements: teamStatements(d.statements),
      };
      return json(viewFor(overview, roleOf(as, d.signers, d.voucherAuthority)));
    }
    if (request.method !== "POST") return fail(405, "method_not_allowed", "GET overview, POST the rest");
    const records = /^records\/([a-z]+)(\/draft)?$/.exec(path);
    if (records) {
      const domain = records[1]!;
      if (!isRegistryDomain(domain)) return fail(404, "not_found", "No such registry");
      if (records[2]) {
        const draft = await bodyOf(request, Draft);
        if (draft === "large") return TOO_LARGE();
        if (draft === null) return fail(400, "bad_request", "{ kind, subject, body }, nothing else");
        if (!limiter.take("drafts", PANEL_LIMITS.writes)) return BUSY();
        return json(draftRecord(d.files, domain, draft, d.now()));
      }
      const signed = await bodyOf(request, Signed);
      if (signed === "large") return TOO_LARGE();
      if (signed === null) return fail(400, "bad_request", "{ message, signer, signature }, nothing else");
      if (!d.signers.includes(signed.signer)) return fail(403, "not_a_signer", "This wallet may not sign records");
      if (!take(signed.signer)) return BUSY();
      return json({ seq: await writeRecord(d.files, domain, signed, { signers: d.signers, now: d.now() }) });
    }
    if (path === "requests") {
      const ask = await bodyOf(request, Ask);
      if (ask === "large") return TOO_LARGE();
      if (ask === null) return fail(400, "bad_request", "{ purpose, wallet, domain, subject, payload }, nothing else");
      if (!limiter.take("drafts", PANEL_LIMITS.writes)) return BUSY();
      return json({ message: issueRequest(ask as typeof ask & { purpose: Purpose }, d.now()) });
    }
    const priv = /^private\/([a-z]+)$/.exec(path);
    if (priv || path === "vouchers/batch") {
      const answer = await bodyOf(request, Answer);
      if (answer === "large") return TOO_LARGE();
      if (answer === null) return fail(400, "bad_request", "{ message, signature }, nothing else");
      if (!limiter.take("verify:all", PANEL_LIMITS.verifyAll)) return BUSY();
      if (priv) {
        const domain = priv[1]!;
        if (!isRegistryDomain(domain)) return fail(404, "not_found", "No such registry");
        const r = await verify(answer, { purpose: "private.set", domain });
        if (!take(r.wallet)) return BUSY();
        writePrivate(d.files, domain, r, { signers: d.signers, now: d.now() });
        return json({ subject: r.subject, saved: true });
      }
      const r = await verify(answer, { purpose: "vouchers.read", domain: "vouchers" });
      if (d.voucherAuthority === null || r.wallet !== d.voucherAuthority)
        return fail(403, "not_the_voucher_authority", "Only the voucher authority reads a batch's lines");
      if (!take(r.wallet)) return BUSY();
      return json(openVoucherLines(d.payouts.vouchers ?? null, d.statements?.indexer ?? null));
    }
    return fail(404, "not_found", "No such route");
  }

  return async function handle(request: Request, url: URL): Promise<Response> {
    if (d.token === null) return fail(404, "not_found", "No such route");
    if (!bearer(request.headers.get("authorization"), d.token))
      return fail(401, "unauthorized", "A team token is required");
    try {
      return await route(request, url.pathname.slice(PANEL_PREFIX.length));
    } catch (caught) {
      if (caught instanceof RecordRefused || caught instanceof PrivateRefused)
        return fail(400, "refused", caught.message);
      if (caught instanceof RequestRefused) return fail(401, "not_verified", "The signed request does not verify");
      return fail(500, "internal", "The ledger could not answer");
    }
  };
}
