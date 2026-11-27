/**
 * Purpose: the Crumbs routes with two users (Sprint 32; crumbs/routes.ts, crumbs/challenges.ts; `.claude/rules/
 *          security-baseline.md`: "Auth and authorization tested with two different users"), no cluster, served on
 *          127.0.0.1 at a port the system picks (Sprint 49): wallet A reads its own balance after signing the issued text, and
 *          fails to read wallet B's every way it can try (B's challenge signed with A's key, A's signed text with B's
 *          wallet written in, A's answer sent again, an expired answer, another purpose's), each told only
 *          `not_verified`, never a balance; a redemption queued and one too large refused; the route and the wallet
 *          rate-limited; a GET, an unknown route and a body with an extra field refused; no answer carries a stack. The
 *          text is Sign-In With Solana's (the review); the abuse cases are in crumbs-abuse.test.ts.
 * Version: 0.1.1 (Sprint 49: an ephemeral port; 0.1.0, the review: Sign-In With Solana's text)
 * Sprint:  32 (BD commissions, Levain goals and Crumbs); 49 (lane qs)
 */
import { afterAll, describe, expect, test } from "bun:test";
import { generateKeyPairSigner, getBase58Decoder, signBytes, type KeyPairSigner } from "@solana/kit";

import { createCrumbsRoutes } from "../src/crumbs/routes";
import { CRUMBS, PRICES } from "../src/domains";
import { createLedgerHandler, serveLedger } from "../src/server";
import { openDomain } from "../src/store";
import { Chain, configWith, DAY, FEB, SOL, USD } from "./statement-kit";

const b58 = getBase58Decoder();
const [a, b] = [await generateKeyPairSigner(), await generateKeyPairSigner()];
const chain = new Chain();
chain.add(FEB, [configWith()]);
chain.campaign({
  ...{ address: "So11111111111111111111111111111111111111112", creator: "11111111111111111111111111111112" },
  ...{ openedAt: FEB + 100, outcome: 2, finalizedAt: FEB + DAY },
  joins: [
    { baker: a.address, side: 0, amount: 10n * SOL, t: FEB + 200, usd: 2_500n * USD },
    { baker: b.address, side: 0, amount: 10n * SOL, t: FEB + 201, usd: 7_000n * USD },
    { baker: "11111111111111111111111111111113", side: 1, amount: SOL, t: FEB + 202, usd: 150n * USD },
  ],
});
const indexer = await chain.indexer();
let now = FEB + 2 * DAY;
const crumbs = openDomain(":memory:", CRUMBS);
const routes = createCrumbsRoutes({
  indexer,
  prices: openDomain(":memory:", PRICES),
  crumbs,
  cluster: "devnet",
  now: () => now,
});
const ledger = createLedgerHandler({
  prices: openDomain(":memory:", PRICES),
  domains: () => [],
  recorder: () => null,
  adminToken: null,
});
// Port 0: the system picks a free one (a fixed 4242 collided with a local helper on the self-hosted CI runner).
const server = serveLedger(ledger, { hostname: "127.0.0.1", port: 0 }, routes);
afterAll(() => server.stop(true));

const post = async (path: string, body: unknown, method = "POST") => {
  const r = await fetch(`http://127.0.0.1:${server.port}${path}`, {
    method,
    body: method === "POST" ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: (await r.json()) as Record<string, unknown> };
};
const sign = async (who: KeyPairSigner, message: string) =>
  b58.decode(await signBytes(who.keyPair.privateKey, new TextEncoder().encode(message)));
const challenge = async (wallet: string, purpose = "balance", crumbsAsked?: number) =>
  (await post("/v1/crumbs/challenge", { purpose, wallet, ...(crumbsAsked ? { crumbs: crumbsAsked } : {}) })).body
    .message as string;

describe("the Crumbs routes, two users", () => {
  test("A reads its own balance, and fails to read B's every way it can try", async () => {
    const mine = await challenge(a.address);
    // Sign-In With Solana's shape: the domain first, so a wallet can tell a page that is not brot.markets.
    expect(mine.split("\n").slice(0, 2)).toEqual([
      "brot.markets wants you to sign in with your Solana account:",
      a.address,
    ]);
    const read = await post("/v1/crumbs/balance", { message: mine, signature: await sign(a, mine) });
    expect(read).toEqual({
      status: 200,
      body: {
        wallet: a.address,
        crumbs: "2500",
        earned: "2500",
        redeemed: "0",
        pending: 0,
        as_of_slot: expect.any(String),
      },
    });
    const denied = { status: 401, body: { error: { code: "not_verified", message: expect.any(String) } } };
    const theirs = await challenge(b.address);
    expect(await post("/v1/crumbs/balance", { message: theirs, signature: await sign(a, theirs) })).toEqual(denied);
    const forged = (await challenge(a.address)).replace(a.address, b.address);
    expect(await post("/v1/crumbs/balance", { message: forged, signature: await sign(a, forged) })).toEqual(denied);
    expect(await post("/v1/crumbs/balance", { message: mine, signature: await sign(a, mine) })).toEqual(denied); // replay
    const late = await challenge(a.address);
    now += 301;
    expect(await post("/v1/crumbs/balance", { message: late, signature: await sign(a, late) })).toEqual(denied);
    const redeemText = await challenge(a.address, "redeem", 1_000);
    expect(await post("/v1/crumbs/balance", { message: redeemText, signature: await sign(a, redeemText) })).toEqual(
      denied,
    );
    expect(JSON.stringify(denied)).not.toContain("7000");
  });

  test("a redemption queued; one above the balance refused, without the balance", async () => {
    const one = await challenge(a.address, "redeem", 2_000);
    expect(await post("/v1/crumbs/redeem", { message: one, signature: await sign(a, one) })).toEqual({
      status: 200,
      body: { redemption: 1, wallet: a.address, crumbs: "2000", state: "queued" },
    });
    const more = await challenge(a.address, "redeem", 1_000);
    const refused = await post("/v1/crumbs/redeem", { message: more, signature: await sign(a, more) });
    expect([refused.status, (refused.body.error as { code: string }).code]).toEqual([409, "not_enough"]);
    expect(JSON.stringify(refused.body)).not.toMatch(/500|2500/);
  });

  test("rate limits, a GET, an unknown route and an extra field refused", async () => {
    let last = 200;
    for (let i = 0; i < 21 && last === 200; i += 1) {
      const text = await challenge(b.address);
      last = (await post("/v1/crumbs/balance", { message: text, signature: await sign(b, text) })).status;
    }
    expect(last).toBe(429); // the 21st read of one wallet within the hour
    expect((await post("/v1/crumbs/balance", null, "GET")).status).toBe(405);
    expect((await post("/v1/crumbs/elsewhere", {})).status).toBe(404);
    expect((await post("/v1/crumbs/challenge", { purpose: "balance", wallet: a.address, extra: 1 })).status).toBe(400);
    expect((await post("/v1/crumbs/challenge", { purpose: "redeem", wallet: a.address, crumbs: 999 })).status).toBe(
      400,
    );
  });
});
