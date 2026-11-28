/**
 * Purpose: Sprint 53's keeper fixes of the guess pot, on LiteSVM with the binary (red team M1, M4 and I4 of Sprint 52's delta round): a pot that another
 *          wallet resolved with a wrong radius and that was confirmed at a LATER pass, five guesses, the right radius US$5 (150, a stake under the counting
 *          minimum, and 155 win: rule CN);
 *          (M1) with the day's bound spent when the pot confirms, the keeper STILL sends `pot_finalize` before the backstop and pays the two
 *          right guesses (the bound held it, and on the backstop's day the next day's finalize was the refund), and the confirmed pot's
 *          backstop marks are said; (I4) the keeper's own right claim ends in ONE transaction that holds the last count and `pot_finalize` (the
 *          indexer's events show both under one signature; its size and compute are measured and printed); (M4) the ranking point goes only to
 *          the two wallets whose guess is inside the confirmed radius, not to all five.
 * Version: 0.1.0
 * Sprint:  53 (lane qs). Needs target/deploy/brot_markets.so.
 */
import { describe, expect, test } from "bun:test";
import { type Address, getCompiledTransactionMessageDecoder, getSignatureFromTransaction, getTransactionEncoder } from "@solana/kit";
import { Status } from "@brot/sdk/read";

import { chainEvents } from "../../indexer/src/points";
import { potContext } from "../../indexer/src/pot-context";
import { potPointsRows } from "../../indexer/src/pot-points";
import * as P from "../../../tests/brot/program";
import { cakeResolveIx } from "../../../tests/brot/questions-cake-flow";
import { entriesOfGuess, recountIx, tallyAll, untilConfirmed } from "../../../tests/brot/questions-guess-kit";
import { joinPot } from "../../../tests/brot/questions-pot-flow";
import { ask, E8, openPot, PotFormat, potWorld, readPot } from "../../../tests/brot/questions-pot-kit";
import { gone, total } from "../../../tests/brot/questions-pot-settle-kit";
import { expectOk, fundedWallet, send, setTime } from "../../../tests/brot/setup";
import { createCakeMemory } from "../src/cake-memory";
import { watchGuess } from "../src/guess-alerts";
import { noteSends, PASS_SENDS_PER_DAY } from "../src/guess-budget";
import { potKeeperOn } from "./kit/pot-keeper";
import { getFrom, indexedOn } from "./kit/served";

const FORMATS = 0b1_0000_1111;
const DAY = 86_400n;
// Rule CN (Sprint 53): the band is a tenth of the COUNTING wallets. The guess ON the value stakes the pot's minimum entry (DUST = 0n here), under the
// counting minimum (ten times it), so it does not count: the nearest counting wallet is at 5, the radius 5, and the dust inside it wins and is ranked.
const DUST = 0n;
const GUESSES: [bigint, bigint][] = [[140n * E8, 1n], [150n * E8, DUST], [155n * E8, 1n], [190n * E8, 5n], [100n * E8, 5n]];
const guessAsk = (w: Parameters<typeof ask>[0]) =>
  ask(w, { usdc: false, feeds: ["SOL"], format: PotFormat.Guess, answerCount: 0, values: [100n * E8, 200n * E8, E8] });

/** A wallet's own lamports (`total` adds the fee vault: taken off). */
const own = async (w: Parameters<typeof total>[0], wallet: Address): Promise<bigint> =>
  (await total(w, [wallet], [], false)).sol - (await total(w, [], [], false)).sol;

async function opened() {
  const w = await potWorld({ formats: FORMATS });
  const k = await potKeeperOn(w, { priceAt: () => 150n * E8 });
  const people = await Promise.all(GUESSES.map(() => fundedWallet(w, 1_000n)));
  const wallets = [w.creator.address, ...people.map((p) => p.address)];
  const before = await total(w, wallets, [], false);
  const each = await Promise.all(people.map((p) => own(w, p.address)));
  const at = await openPot(w, guessAsk(w), "paid", { extra: [P.SOL_USD_ACCOUNT] });
  expectOk(at.sent);
  const dust = readPot(w, at.pot).min_entry_lamports as bigint;
  for (const [i, [guess, n]] of GUESSES.entries()) expectOk(await joinPot(w, people[i]!, at, 0, n === DUST ? dust : n * P.SOL, { guess }));
  const accounts = [at.pot, at.vault, at.cake, at.question];
  setTime(w.client, BigInt(readPot(w, at.pot).deadline_at) + 30n);
  return { w, k, at, people, wallets, before, each, accounts };
}

/** Another wallet resolved first with US$40 and the right radius was reached at a later pass by hand; the pot is confirmed, NOT finalized. */
async function confirmedAtALaterPass() {
  const l = await opened();
  const { w, k, at, people } = l;
  expect((await k.cycle()).report.recorded).toBe(1);
  expectOk(await send(w, [cakeResolveIx(at.cake, at.pot, 40n * E8)]));
  const final = BigInt(readPot(w, at.pot).review_ends_at);
  setTime(w.client, final + 1n);
  const entries = await entriesOfGuess(w, at, people.map((p) => p.address));
  await tallyAll(w, at, entries);
  await untilConfirmed(w, at, entries);
  const pot = readPot(w, at.pot);
  expect([pot.status, pot.guess_state, BigInt(pot.guess.radius_confirmed)]).toEqual([Status.InReview, 3, 5n * E8]);
  return { ...l, final, limit: final + 2_592_000n };
}

async function toClose(l: { w: Awaited<ReturnType<typeof opened>>["w"]; k: Awaited<ReturnType<typeof opened>>["k"]; at: { pot: Address } }) {
  for (let run = 0; run < 16 && !gone(l.w, l.at.pot); run++) {
    await l.k.cycle();
    l.w.client.svm.expireBlockhash();
  }
}

describe("M1: the daily bound never holds a confirmed pot's pot_finalize", () => {
  test("the day's bound spent when the pot confirms, 100 s before the backstop: the keeper finalizes, the two right guesses are paid, a mark is said", async () => {
    const l = await confirmedAtALaterPass();
    const { w, k, at } = l;
    const eve = l.limit - 100n;
    setTime(w.client, eve);
    noteSends(k.deps.memory, at.pot, eve, PASS_SENDS_PER_DAY); // the confirming tally was the day's 200th transaction
    const mark = k.alerts.length;
    const { view } = await k.cycle();
    w.client.svm.expireBlockhash();
    // The harness's cycle does not run the runner's watch: it is called on the cycle's own view, as the runner does.
    const out: string[] = [];
    watchGuess({ memory: createCakeMemory(), alerter: { alert: (kind: string, key: string) => out.push(`${kind}:${key}`) > 0 } }, view);
    expect(out.filter((a) => a.startsWith("guess_unconfirmed"))).toEqual([`guess_unconfirmed:${at.pot}:left:3600`]);
    await toClose(l);
    expect(k.alerts.slice(mark).filter((a) => a.includes(":daily:"))).toEqual([]); // `pot_finalize` is no counted transaction: the bound never speaks
    const body = await getFrom(await indexedOn(k), `/api/v1/pots/${at.pot}`);
    expect(body).toMatchObject({ phase: "closed", settle_mode: "Split" });
    expect(body.view).toMatchObject({ state: "confirmed", confirmed_radius: String(5n * E8), winners: 2 });
    const net = (await Promise.all(l.people.map((p) => own(w, p.address)))).map((a, i) => a - l.each[i]!);
    expect(net[1]! > 0n && net[2]! > 0n && net[0]! < 0n && net[3]! < 0n && net[4]! < 0n).toBe(true);
    expect(await total(w, l.wallets, l.accounts, false)).toEqual(l.before); // every unit accounted for, the fee vault's included
  }, 600_000);

  test("the backstop's day, the radius not confirmed, the day's bound spent: the refund's pot_finalize is not held and every baker is whole", async () => {
    const l = await opened();
    const { w, k, at, people } = l;
    expect((await k.cycle()).report.recorded).toBe(1);
    expectOk(await send(w, [cakeResolveIx(at.cake, at.pot, 40n * E8)]));
    const final = BigInt(readPot(w, at.pot).review_ends_at);
    setTime(w.client, final + 1n);
    const entries = await entriesOfGuess(w, at, people.map((p) => p.address));
    await tallyAll(w, at, entries); // pass 1 fails (the claim was wrong); one recount starts pass 2, which is running and not confirmed
    expectOk(await send(w, [recountIx(at)]));
    expect([readPot(w, at.pot).guess_state, (readPot(w, at.pot).guess as { pass: number }).pass]).toEqual([1, 2]);
    const day = final + 2_592_000n + 10n; // past the limit
    setTime(w.client, day);
    noteSends(k.deps.memory, at.pot, day, PASS_SENDS_PER_DAY);
    await toClose(l);
    const body = await getFrom(await indexedOn(k), `/api/v1/pots/${at.pot}`);
    expect(body).toMatchObject({ phase: "closed", settle_mode: "Refund" });
    expect((await Promise.all(people.map((p) => own(w, p.address)))).map((a, i) => a - l.each[i]!).every((n) => n === 0n)).toBe(true);
    expect(await total(w, l.wallets, l.accounts, false)).toEqual(l.before);
  }, 600_000);

  test("M4: the ranking point goes to the two wallets inside the confirmed radius, not to all five", async () => {
    const l = await confirmedAtALaterPass();
    await toClose(l);
    const store = await indexedOn(l.k);
    const rows = potPointsRows(chainEvents(store), potContext(store));
    const points = l.people.map((p) => rows.find((r) => r.wallet === p.address)?.points ?? 0);
    const entered = l.people.map((p) => rows.find((r) => r.wallet === p.address)?.entered ?? 0);
    console.log(`M4: guesses 140, 150, 155, 190, 100 at a measure of 150, radius 5: ranking points ${points.join(", ")}`);
    expect([points, entered]).toEqual([[0, 1, 1, 0, 0], [1, 1, 1, 1, 1]]);
  }, 600_000);
});

describe("I4: the last count and pot_finalize in one transaction", () => {
  test("the keeper's own right claim: the pass ends and the pot is finalized under ONE signature, closed to the last unit", async () => {
    const l = await opened();
    const { w, k, at } = l;
    // Every transaction LiteSVM lands, with its wire size, its compute units and its instruction count, by signature.
    const landed = new Map<string, { bytes: number; units: number; instructions: number }>();
    const svm = w.client.svm as unknown as { sendTransaction(tx: never): { computeUnitsConsumed?: () => bigint } };
    const land = svm.sendTransaction.bind(svm);
    svm.sendTransaction = (tx: never) => {
      const result = land(tx);
      const message = getCompiledTransactionMessageDecoder().decode((tx as unknown as { messageBytes: Uint8Array }).messageBytes);
      landed.set(getSignatureFromTransaction(tx), {
        bytes: getTransactionEncoder().encode(tx).length,
        units: Number(result.computeUnitsConsumed?.() ?? 0n),
        instructions: (message as unknown as { instructions: unknown[] }).instructions.length,
      });
      return result;
    };
    expect((await k.cycle()).report.recorded).toBe(1);
    expect((await k.cycle()).report.resolved).toBe(1);
    expect(BigInt(readPot(w, at.pot).guess_state)).toBe(1n);
    setTime(w.client, BigInt(readPot(w, at.pot).review_ends_at) + 1n);
    await toClose(l);
    expect(gone(w, at.pot)).toBe(true);
    expect(await total(w, l.wallets, l.accounts, false)).toEqual(l.before);
    const events = chainEvents(await indexedOn(k)).filter((e) => "pot" in e.data && e.data.pot === at.pot);
    const finalized = events.find((e) => e.name === "PotFinalized")!;
    const lastCount = events.filter((e) => e.name === "PotTallied").at(-1)!;
    console.log(`I4: PotFinalized in ${finalized.key.signature.slice(0, 8)}, the last PotTallied in ${lastCount.key.signature.slice(0, 8)}`);
    expect(finalized.key.signature).toBe(lastCount.key.signature);
    const ride = landed.get(finalized.key.signature)!;
    console.log(`I4 measured: the count-and-finalize transaction is ${ride.bytes} bytes of 1,232, ${ride.units} compute units, ${ride.instructions} instructions (the budget's two included)`);
    expect(ride.bytes).toBeLessThanOrEqual(1_232);
  }, 600_000);
});
