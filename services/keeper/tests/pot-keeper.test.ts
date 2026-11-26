/**
 * Purpose: the keeper alone drives a pot from its opening to its close, with the program (Sprint 50, lane qs;
 *          QUESTION-FORMATS-SPEC 1.0.5 sections 3.4, 5.1 and 7.2), through the binary in LiteSVM behind the keeper's
 *          in-process RPC (kit/pot-keeper.ts), question 63's shape (which of BTC, SOL and ETH rises most), in SOL and in
 *          USDC: the baselines recorded after the opening's minute and the measures after the deadline, each by the
 *          keeper's own `cake_record`, `cake_resolve`, then, once the review window has ended, the tally of every join,
 *          the snapshot, each entry's payment, the fee, the share, the opening prize and the close, every account gone
 *          and every lamport and unit at a named payee, as the program's own walk checks it. A cancelled pot is settled
 *          and closed; an idle chain costs one discovery and no pot read an hour; with the settlement off the Cake is
 *          recorded and resolved and nothing is paid; one pot whose reads fail never stops another. Pyth's posting is the
 *          one stand-in. Needs the SBF build (the devnet one).
 * Version: 0.1.0
 * Sprint:  50 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { Status } from "@brot/sdk/read";

import { potCancelIx, potJoinIx } from "../../../tests/brot/questions-pot-flow";
import { ask, openPot, potWorld, readPot } from "../../../tests/brot/questions-pot-kit";
import { gone, total } from "../../../tests/brot/questions-pot-settle-kit";
import { expectOk, fundedWallet, send, setTime } from "../../../tests/brot/setup";
import { handle } from "../../indexer/src/api/routes";
import { openStore } from "../../indexer/src/db/store";
import { createIngest } from "../../indexer/src/ingest";
import { noLive } from "../../indexer/tests/fake-chain";
import { potKeeperOn } from "./kit/pot-keeper";
import { holds, opened, toReview, toTheClose } from "./kit/pot-life";

describe("the keeper takes a pot from its opening to its close", () => {
  for (const usdc of [false, true]) {
    test(`${usdc ? "USDC" : "SOL"}: 63's shape records, resolves, tallies, snapshots, pays and closes to the last unit`, async () => {
      const l = await opened(usdc);
      const { w, at, k, people } = l;
      const first = await holds(l, people[0]!.address);
      await toReview(l);
      const sent = await toTheClose(l);
      for (const account of l.accounts) expect(gone(w, account)).toBe(true);
      if (usdc) expect(gone(w, at.tokenVault)).toBe(true);
      // Every lamport and unit is at a named payee: the wallets, the accounts' rents and the fee vault.
      expect(await total(w, l.wallets, l.accounts, usdc)).toEqual(l.before);
      // A is on the winning answer and gained; B and C lost their stakes.
      expect((await holds(l, people[0]!.address)) > first).toBe(true);
      expect(sent.landed).toBeGreaterThan(8);
      expect(k.alerts.filter((a) => a.startsWith("pot_step_spent"))).toEqual([]);
      expect(k.logs.filter((e) => e.event === "pot-error")).toEqual([]);
    }, 120_000);
  }

  test("a cancelled pot is settled and closed: its prize back to the opener, every rent to its payer", async () => {
    const l = await opened(false, { bakers: false });
    const { w, at, k } = l;
    expectOk(await send(w, [await potCancelIx(w.creator, at.pot)]));
    expect(readPot(w, at.pot).status).toBe(Status.Settled);
    for (let run = 0; run < 4 && !gone(w, at.pot); run++) await k.cycle();
    for (const account of l.accounts) expect(gone(w, account)).toBe(true);
    expect(await total(w, l.wallets, l.accounts, false)).toEqual(l.before);
  }, 120_000);
});

const get = async (store: ReturnType<typeof openStore>, path: string) =>
  (await handle(store, new Request(`http://127.0.0.1:4201${path}`), { corsOrigin: "*" }).json()) as Record<string, any>;

describe("the two 30-day backstops", () => {
  const DAY = 86_400n;

  test("a Cake nobody recorded is resolved at its 30-day limit as MissedWindow, and the refund is paid and closed", async () => {
    const w = await potWorld();
    const people = [await fundedWallet(w, 1_000n), await fundedWallet(w, 1_000n)];
    const wallets = [w.creator.address, ...people.map((p) => p.address)];
    const before = await total(w, wallets, [], false);
    const at = await openPot(w, ask(w, {}));
    expectOk(at.sent);
    for (const [i, p] of people.entries()) expectOk(await send(w, [await potJoinIx(w, p, at, i, 1_000_000_000n)]));
    const k = await potKeeperOn(w, { key: false, backstopOnly: true });
    const deadline = readPot(w, at.pot).deadline_at as bigint;
    setTime(w.client, deadline + 29n * DAY);
    expect((await k.cycle()).report.resolved).toBe(0); // a day short: the keeper waits (backstop-only)
    setTime(w.client, deadline + 30n * DAY + 1n);
    expect((await k.cycle()).report.resolved).toBe(1);
    expect(readPot(w, at.pot)).toMatchObject({ status: Status.InReview, void_reason: 1 }); // MissedWindow
    setTime(w.client, (readPot(w, at.pot).review_ends_at as bigint) + 1n);
    for (let run = 0; run < 8 && !gone(w, at.pot); run++) await k.cycle();
    for (const account of [at.pot, at.vault, at.cake, at.question]) expect(gone(w, account)).toBe(true);
    // A technical failure returns everything: the entries whole, the opening's price too (Brot keeps no fee).
    expect(await total(w, wallets, [at.pot, at.vault, at.cake, at.question], false)).toEqual(before);
  }, 120_000);

  test("a pot nobody finalized is finalized 30 days after it became final, as a refund with no tally", async () => {
    const l = await opened(false);
    const { w, at, k } = l;
    await toReview(l);
    const ends = readPot(w, at.pot).review_ends_at as bigint;
    setTime(w.client, ends + 30n * DAY);
    // The question became final at the window's end; 30 days later the snapshot needs no tally.
    for (let run = 0; run < 8 && !gone(w, at.pot); run++) await k.cycle();
    // The program's own record of it: the snapshot was the backstop's (a Refund with MissedWindow, no tally needed).
    const store = openStore(":memory:");
    await createIngest(k.chain.rpc, store, { readLive: noLive, cluster: "devnet" }).refresh();
    expect((await get(store, `/api/v1/pots/${at.pot}`)).snapshot).toMatchObject({ mode: "Refund", backstop: true });
    expect((await get(store, `/api/v1/pots/${at.pot}`)).void_reason).toBe("MissedWindow");
    for (const account of l.accounts) expect(gone(w, account)).toBe(true);
    expect(await total(w, l.wallets, l.accounts, false)).toEqual(l.before);
    expect(k.alerts.filter((a) => a.startsWith("pot_step_spent"))).toEqual([]);
  }, 120_000);
});
