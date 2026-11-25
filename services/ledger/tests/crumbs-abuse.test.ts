/**
 * Purpose: the Crumbs routes under abuse (Sprint 32's review; crumbs/routes.ts, crumbs/challenges.ts, server.ts), no
 *          cluster, served on 127.0.0.1 at a port the system gives (port 0, Sprint 49's fix round; no two runs collide):
 *          one client past its limit is refused while another
 *          is still answered, so no single client spends a route for everyone; neither garbage nor throwaway keys from
 *          many clients spend the owners' shared budget, which only verified wallets with Crumbs spend (the second and
 *          third reviews); the limiter checks without counting, forgets each key after its own window and puts new keys
 *          past its cap in their bucket; challenges asked for a wallet by others never push its owner's out (nothing is
 *          stored per wallet); a forged request id refused without spending the real text's nonce; a body over 4 KB
 *          refused with 413 by its declared length and by what arrives (a chunked body declares none), and one over the
 *          server's 8 KB cap refused too; and no such answer carries a balance.
 * Version: 0.3.0 (the third review: throwaway keys, the limiter's check; 0.2.0, the shared budget, windows and cap)
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */
import { afterAll, describe, expect, test } from "bun:test";
import { generateKeyPairSigner, getBase58Decoder, signBytes, type KeyPairSigner } from "@solana/kit";

import { createLimiter } from "../src/crumbs/challenges";
import { createCrumbsRoutes, MAX_BODY } from "../src/crumbs/routes";
import { LIMITS } from "../src/crumbs/rules";
import { CRUMBS, PRICES } from "../src/domains";
import { createLedgerHandler, serveLedger } from "../src/server";
import { openDomain } from "../src/store";
import { Chain, configWith, DAY, FEB, SOL, USD } from "./statement-kit";

const b58 = getBase58Decoder();
const owner = await generateKeyPairSigner();
const chain = new Chain();
chain.add(FEB, [configWith()]);
chain.campaign({
  ...{ address: "So11111111111111111111111111111111111111112", creator: "11111111111111111111111111111112" },
  ...{ openedAt: FEB + 100, outcome: 2, finalizedAt: FEB + DAY },
  joins: [
    { baker: owner.address, side: 0, amount: 10n * SOL, t: FEB + 200, usd: 2_500n * USD },
    { baker: "11111111111111111111111111111113", side: 1, amount: SOL, t: FEB + 202, usd: 150n * USD },
  ],
});
const indexer = await chain.indexer();
const stores = { prices: openDomain(":memory:", PRICES), crumbs: openDomain(":memory:", CRUMBS) };
const routes = createCrumbsRoutes({ indexer, ...stores, cluster: "devnet", now: () => FEB + 2 * DAY });
const ledger = createLedgerHandler({
  prices: stores.prices,
  domains: () => [],
  recorder: () => null,
  adminToken: null,
});
const server = serveLedger(ledger, { hostname: "127.0.0.1", port: 0 }, routes);
afterAll(() => server.stop(true));
const URL_OF = (path: string) => `http://127.0.0.1:${server.port}${path}`;

const post = async (path: string, body: string | ReadableStream<Uint8Array>, client: string) => {
  const headers = { "content-type": "application/json", "x-brot-client": client };
  const r = await fetch(URL_OF(path), { method: "POST", body, headers, duplex: "half" } as RequestInit);
  return { status: r.status, text: await r.text() };
};
const ask = (wallet: string, client: string) =>
  post("/v1/crumbs/challenge", JSON.stringify({ purpose: "balance", wallet }), client);
const textOf = async (client: string) => JSON.parse((await ask(owner.address, client)).text).message as string;
const sign = async (who: KeyPairSigner, message: string) =>
  b58.decode(await signBytes(who.keyPair.privateKey, new TextEncoder().encode(message)));
const read = async (message: string, client: string) =>
  post("/v1/crumbs/balance", JSON.stringify({ message, signature: await sign(owner, message) }), client);
const codeOf = (r: { text: string }) => (JSON.parse(r.text) as { error?: { code: string } }).error?.code;

describe("the Crumbs routes under abuse", () => {
  test("one client past its limit is refused; another is still answered", async () => {
    const statuses: number[] = [];
    for (let i = 0; i <= LIMITS.challenge.perClient.count; i += 1)
      statuses.push((await ask(owner.address, "client-flood")).status);
    expect([statuses.slice(0, -1).every((s) => s === 200), statuses.at(-1)]).toEqual([true, 429]);
    expect((await ask(owner.address, "client-other")).status).toBe(200);
  });

  test("neither garbage nor throwaway keys from many clients spend the owners' shared budget", async () => {
    // 31 clients, 10 answers each (their own limit): 310 > the 300 redemptions a minute the route shares.
    const garbage = JSON.stringify({ message: "not a text the ledger issued", signature: "1".repeat(64) });
    for (let c = 0; c < 31; c += 1)
      for (let i = 0; i < LIMITS.redeem.perClient.count; i += 1)
        expect((await post("/v1/crumbs/redeem", garbage, `garbage-${String(c).padStart(4, "0")}`)).status).toBe(401);
    // 31 more, each with a key of its own that verifies but has no Crumbs (the third review): 409, no shared budget.
    const redeem = async (who: KeyPairSigner, client: string) => {
      const body = JSON.stringify({ purpose: "redeem", wallet: who.address, crumbs: 1_000 });
      const text = JSON.parse((await post("/v1/crumbs/challenge", body, client)).text).message as string;
      return post("/v1/crumbs/redeem", JSON.stringify({ message: text, signature: await sign(who, text) }), client);
    };
    for (let c = 0; c < 31; c += 1) {
      const [key, client] = [await generateKeyPairSigner(), `throwaway-${String(c).padStart(4, "0")}`];
      for (let i = 0; i < LIMITS.redeem.perClient.count; i += 1) expect((await redeem(key, client)).status).toBe(409);
    }
    const queued = await redeem(owner, "client-late");
    expect([queued.status, JSON.parse(queued.text).state]).toEqual([200, "queued"]);
  });

  test("the limiter forgets each key after its own window, and new keys past its cap share their bucket", () => {
    let t = 1_000;
    const limiter = createLimiter(() => t, { maxKeys: 2, overflow: () => "overflow" });
    expect(limiter.room("a", { count: 1, seconds: 60 })).toBe(true); // a check counts nothing
    const [minute, hour] = [
      { count: 1, seconds: 60 },
      { count: 1, seconds: 3_600 },
    ];
    expect([
      limiter.take("a", minute),
      limiter.take("w", hour),
      limiter.take("b", minute),
      limiter.take("c", minute),
    ]).toEqual([true, true, true, false]); // "b" and "c" share the overflow bucket
    t += 61; // a minute later: "a" and the overflow are swept, the hour-long "w" stays
    expect([limiter.take("b", minute), limiter.take("w", hour), limiter.size]).toEqual([true, false, 2]);
  });

  test("challenges others ask for a wallet never push its owner's out", async () => {
    const mine = await textOf("client-owner");
    for (let i = 0; i < 40; i += 1) await ask(owner.address, `stranger-${String(i).padStart(4, "0")}`);
    const answer = await read(mine, "client-owner");
    expect([answer.status, JSON.parse(answer.text).earned]).toEqual([200, "2500"]); // its own balance, answered
  });

  test("a forged request id is refused without spending the real text's nonce", async () => {
    const real = await textOf("client-forge");
    const forged = real.slice(0, -1) + (real.endsWith("0") ? "1" : "0");
    const refused = await read(forged, "client-forge");
    expect([refused.status, codeOf(refused), refused.text.includes("2500")]).toEqual([401, "not_verified", false]);
    const larger = real.replace(
      "Show my Crumbs balance.",
      "Redeem 9000 Crumbs for US$18 of entry vouchers, valid 60 days once loaded.",
    );
    expect(codeOf(await read(larger, "client-forge"))).toBe("not_verified");
    expect((await read(real, "client-forge")).status).toBe(200);
  });

  test("a body over 4 KB is refused by its length and by what arrives; over 8 KB by the server", async () => {
    const big = JSON.stringify({ message: "x".repeat(MAX_BODY), signature: "1" });
    const declared = await post("/v1/crumbs/balance", big, "client-large");
    expect([declared.status, codeOf(declared)]).toEqual([413, "too_large"]);
    const stream = new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode(big));
        c.close();
      },
    });
    const chunked = await post("/v1/crumbs/balance", stream, "client-chunks");
    expect([chunked.status, codeOf(chunked)]).toEqual([413, "too_large"]);
    const huge = await post("/v1/crumbs/balance", "x".repeat(20_000), "client-huge");
    expect([huge.status, huge.text.includes("2500")]).toEqual([413, false]);
  });
});
