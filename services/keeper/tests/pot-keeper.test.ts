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

import { later, minuteOf } from "../../../tests/brot/questions-cake-flow";
import { potCancelIx, potJoinIx } from "../../../tests/brot/questions-pot-flow";
import { ask, openPot, potWorld, readPot } from "../../../tests/brot/questions-pot-kit";
import { gone, total } from "../../../tests/brot/questions-pot-settle-kit";
import { balance, expectOk, fundedWallet, send, setTime } from "../../../tests/brot/setup";
import { escrowPda, giveAway } from "../../../tests/brot/escrow-kit";
import { ataOf, closeTokenAccount, setTokenState, tokenBalance } from "../../../tests/brot/usdc-kit";
import { fundUsdc, USD, usdcBaker, type UsdcWorld } from "../../../tests/brot/usdc-support";
import { opened, PRICES, toReview, toTheClose, holds, type Life } from "./kit/pot-life";
import { handle } from "../../indexer/src/api/routes";
import { openStore } from "../../indexer/src/db/store";
import { createIngest } from "../../indexer/src/ingest";
import { noLive } from "../../indexer/tests/fake-chain";
import { potKeeperOn } from "./kit/pot-keeper";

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

describe("a USDC pot never waits for one wallet's account", () => {
  test("a frozen and a given-away account's payout goes to its escrow, a missing account's is held until it is opened", async () => {
    const w = await potWorld();
    const [winner, frozen, given, missing, loser] = [
      ...[await usdcBaker(w), await usdcBaker(w), await usdcBaker(w), await usdcBaker(w), await usdcBaker(w)],
    ];
    const at = await openPot(w, ask(w, { usdc: true }));
    expectOk(at.sent);
    for (const baker of [winner, frozen, given, missing])
      expectOk(await send(w, [await potJoinIx(w, baker, at, 0, 10n * USD)]));
    expectOk(await send(w, [await potJoinIx(w, loser, at, 1, 10n * USD)]));
    const ata = (who: { address: string }) => ataOf(who.address as never, w.mint);
    setTokenState(w, await ata(frozen), 2);
    giveAway(w, await ata(given), (await fundedWallet(w)).address);
    closeTokenAccount(w, await ata(missing));
    const opens = minuteOf(readPot(w, at.pot).opens_at as bigint);
    const k = await potKeeperOn(w, { prices: PRICES, what: (t: bigint) => (t === opens ? 0 : 1) });
    const l = { w, at, k } as Life;
    await toReview(l);
    setTime(w.client, (readPot(w, at.pot).review_ends_at as bigint) + 1n);
    for (let run = 0; run < 3; run++) await k.cycle();
    // The missing account holds its entry and so the pot's close; every other payout is made.
    expect(gone(w, at.pot)).toBe(false);
    expect(k.alerts.filter((a) => a === `payout_held:${at.pot}`).length).toBeGreaterThanOrEqual(1);
    expect(tokenBalance(w, await ata(missing))).toBe(0n);
    const paid = tokenBalance(w, await ata(winner)) - (10_000n * USD - 10n * USD);
    expect(paid > 10n * USD).toBe(true);
    expect([
      tokenBalance(w, await escrowPda(at.pot, frozen.address, w.mint)),
      tokenBalance(w, await escrowPda(at.pot, given.address, w.mint)),
    ]).toEqual([paid, paid]);
    expect(k.usdc.escrows.size).toBe(2); // remembered for their release
    // Its owner opens the account: the next runs pay it and close the pot.
    await fundUsdc(w, missing.address, 0n);
    for (let run = 0; run < 4 && !gone(w, at.pot); run++) await k.cycle();
    for (const account of [at.pot, at.vault, at.cake, at.question, at.tokenVault]) expect(gone(w, account)).toBe(true);
    expect(tokenBalance(w, await ata(missing))).toBe(paid);
    expect(k.logs.filter((e) => e.event === "pot-error")).toEqual([]);
  }, 180_000);
});

describe("what the keeper reads and sends", () => {
  test("with the settlement off the Cake is recorded and resolved, and nothing of the pot is paid", async () => {
    const l = await opened(false, { settle: false });
    await toReview(l);
    setTime(l.w.client, (readPot(l.w, l.at.pot).review_ends_at as bigint) + 1n);
    const { pots } = await l.k.cycle();
    expect(pots).toBeNull();
    expect(readPot(l.w, l.at.pot)).toMatchObject({ status: Status.InReview, joins_tallied: 0 });
  }, 120_000);

  test("an idle chain costs no pot read between two discoveries, and a chain with no pot format none at all", async () => {
    const on = await potWorld();
    const busy = await potKeeperOn(on, { stepMs: 60_000 });
    const programReads = (k: typeof busy) => k.chain.calls.filter((c) => c === "getProgramAccounts").length;
    await busy.cycle();
    const afterFirst = programReads(busy);
    for (let i = 0; i < 5; i++) await busy.cycle();
    // The campaigns' listing every cycle, the pots' discovery once for the first hour.
    expect(programReads(busy) - afterFirst).toBe(5);
    expect(busy.chain.calls.filter((c) => c === "getMultipleAccounts").length).toBeLessThanOrEqual(6);
    const off = await potKeeperOn(await potWorld({ formats: 0b11 }), { stepMs: 60_000 });
    for (let i = 0; i < 3; i++) await off.cycle();
    expect(programReads(off)).toBe(3);
  }, 120_000);

  test("one pot whose reads fail never stops another, and the failed one is tried again", async () => {
    const l = await opened(false);
    // A second pot, in USDC (another question), with no entry: nothing of it needs a listing.
    const second = await openPot(l.w, ask(l.w, { usdc: true }));
    expectOk(second.sent);
    later(l.w, 10n);
    await l.k.cycle();
    setTime(l.w.client, (readPot(l.w, l.at.pot).deadline_at as bigint) + 30n);
    await l.k.cycle();
    expect((await l.k.cycle()).report.resolved).toBe(2);
    setTime(l.w.client, (readPot(l.w, l.at.pot).review_ends_at as bigint) + 1n);
    // The first pot's entries cannot be listed (a rate limit that outlasts the retries).
    let failing = true;
    l.k.chain.answer("getProgramAccounts", (params) => {
      const filters = JSON.stringify(params[1] ?? {}, (_, v) => (typeof v === "bigint" ? v.toString() : v));
      if (failing && filters.includes(l.at.pot)) throw new Error("429 too many requests");
      return undefined;
    });
    for (let i = 0; i < 4 && !gone(l.w, second.pot); i++) await l.k.cycle();
    expect(gone(l.w, second.pot)).toBe(true);
    expect(gone(l.w, l.at.pot)).toBe(false);
    expect(l.k.logs.some((e) => e.event === "pot-error" && e.fields.pot === l.at.pot)).toBe(true);
    failing = false;
    for (let i = 0; i < 6 && !gone(l.w, l.at.pot); i++) await l.k.cycle();
    expect(gone(l.w, l.at.pot)).toBe(true);
  }, 180_000);
});
