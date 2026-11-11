/**
 * Purpose: the panel's route to the ledger (Sprint 33; ops/ledger-route.ts), without Next or a network: refused when the
 *          panel is off, from another origin, without a team session, without the ledger, on another path; a signed
 *          body naming another wallet than the session's is refused before the ledger is asked; the ledger's own
 *          refusal (a record without a team signature) keeps its status and sentence; a draft goes through; and each
 *          session wallet's requests are limited.
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5)
 */
import { describe, expect, test } from "bun:test";

import type { AdminSettings } from "../access/settings";
import { createLedgerLimiter, handleLedger, LEDGER_PER_MINUTE, type LedgerDeps } from "./ledger-route";

const WALLET = `${"1".repeat(31)}T`;
const OTHER = `${"1".repeat(31)}U`;
const S: AdminSettings = {
  ...{ secret: "s".repeat(48), origin: "https://brot.markets", secure: true, basePath: "/dev0x", chain: "devnet" },
  ...{ indexer: null, bot: null, ledger: { url: "http://127.0.0.1:4203", token: "t".repeat(40) }, roles: new Map() },
  ...{ brioche: null, pretzel: null, vitrine: null },
};
let clock = 1_800_000_000;
const deps = (over: Partial<LedgerDeps> = {}, answer = { status: 200, body: { seq: 1 } as unknown }) => {
  const seen: { url: string; body: unknown }[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    seen.push({ url, body: JSON.parse(String(init.body)) });
    return new Response(JSON.stringify(answer.body), { status: answer.status });
  }) as unknown as typeof fetch;
  return {
    seen,
    deps: {
      limiter: createLedgerLimiter(),
      settings: () => S,
      session: async () => ({ wallet: WALLET, expiresAt: 0 }),
      now: () => clock,
      fetcher,
      ...over,
    },
  };
};
const post = (body: unknown, origin = "https://brot.markets") =>
  new Request("https://brot.markets/dev0x/admin/ledger/x", {
    method: "POST",
    headers: { origin },
    body: JSON.stringify(body),
  });
const code = async (r: Response) => [r.status, ((await r.json()) as { error?: { code: string } }).error?.code];
const record = (signer: string) => ({ message: "m", signer, signature: "s" });

describe("the panel's route to the ledger", () => {
  test("off, another origin, no session, no ledger, another path", async () => {
    const d = deps();
    expect(await code(await handleLedger(post({}), "records/bd", { ...d.deps, settings: () => null }))).toEqual([
      503,
      "admin_off",
    ]);
    expect(await code(await handleLedger(post({}, "https://evil.example"), "records/bd", d.deps))).toEqual([
      403,
      "cross_origin",
    ]);
    expect(await code(await handleLedger(post({}), "records/bd", { ...d.deps, session: async () => null }))).toEqual([
      401,
      "signed_out",
    ]);
    expect(
      await code(await handleLedger(post({}), "records/bd", { ...d.deps, settings: () => ({ ...S, ledger: null }) })),
    ).toEqual([503, "ledger_off"]);
    expect(await code(await handleLedger(post({}), "prices/latest", d.deps))).toEqual([404, "not_found"]);
    expect(d.seen).toEqual([]);
  });

  test("a signed body names the session's wallet, or the ledger is never asked", async () => {
    const d = deps();
    expect(await code(await handleLedger(post(record(OTHER)), "records/bd", d.deps))).toEqual([403, "other_wallet"]);
    const ask = { message: `brot.markets wants you to sign a request with your Solana account:\n${OTHER}\n` };
    expect(await code(await handleLedger(post(ask), "private/bd", d.deps))).toEqual([403, "other_wallet"]);
    expect(d.seen).toEqual([]);
    const ok = await handleLedger(post(record(WALLET)), "records/bd", d.deps);
    expect(await ok.json()).toEqual({ seq: 1 });
    expect(d.seen[0]!.url).toBe("http://127.0.0.1:4203/internal/v1/panel/records/bd");
  });

  test("the ledger's refusal of a record without a team signature keeps its status and sentence", async () => {
    const refusal = {
      status: 403,
      body: { error: { code: "not_a_signer", message: "This wallet may not sign records" } },
    };
    const d = deps({}, refusal);
    const r = await handleLedger(post(record(WALLET)), "records/levain", d.deps);
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual({ error: { code: "ledger_refused", message: "This wallet may not sign records" } });
  });

  test("a draft needs no signature; each session wallet is limited", async () => {
    clock += 1_000;
    const d = deps({}, { status: 200, body: { message: "text", subject: "bd-1", seq: 1 } });
    const statuses: number[] = [];
    for (let i = 0; i <= LEDGER_PER_MINUTE; i += 1)
      statuses.push(
        (await handleLedger(post({ kind: "bd.end", subject: "bd-1", body: {} }), "records/bd/draft", d.deps)).status,
      );
    expect(statuses.slice(0, LEDGER_PER_MINUTE).every((s) => s === 200)).toBe(true);
    expect(statuses.at(-1)).toBe(429);
  });
});
