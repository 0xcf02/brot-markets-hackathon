/**
 * Purpose: a pot from its opening to its close, through the binary in LiteSVM, in SOL and in USDC (QUESTION-FORMATS-SPEC
 *          1.0.5 sections 5.1, 7.1 to 7.5; Sprint 50's definition of done): the four questions' common shape, "which
 *          rises most", opens paid, takes joins on every answer (a wallet on two, one with Turbo, a late one), a third
 *          party's prize and the creator's own, records, resolves, is confirmed, tallied, finalized, settled and closed.
 *          The books equal the vault after every instruction (I25), the pot's seven accounts and every `PotEntry` and
 *          `PotJoin` are gone at the end, and every lamport and every unit has a named payee. Needs the SBF build.
 *          Filter: `bun test tests/ -t "pot settle"`.
 * Version: 0.1.0
 * Sprint:  50 (the pot's tally, snapshot, payments and close)
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import * as P from "./program";
import { cakeResolveIx, later } from "./questions-cake-flow";
import { joinPot, potAddPrizeIx, potConfirmIx, recordAll } from "./questions-pot-flow";
import { ask, E8, openPot, potWorld, readPot } from "./questions-pot-kit";
import { entriesOf, settleAll } from "./questions-pot-settle-kit";
import { balance, expectOk, fundedWallet, now, send, setTime } from "./setup";
import { ataOf, feeVaultTokenPda, tokenBalance } from "./usdc-kit";
import { USD, usdcBaker } from "./usdc-support";

const gone = (
  w: { client: { svm: { getAccount(a: Address): { exists: boolean; data: Uint8Array } } } },
  a: Address,
) => {
  const account = w.client.svm.getAccount(a);
  return !account.exists || account.data.length === 0;
};

/** Everything the named wallets and the fee vault hold, SOL and (for a USDC pot) units, plus the accounts' rents. */
async function total(w: any, wallets: Address[], accounts: Address[], mint?: Address) {
  const sol = [...wallets, ...accounts, await P.feeVaultPda()].reduce((sum, a) => sum + balance(w, a), 0n);
  if (!mint) return { sol, units: 0n };
  const atas = await Promise.all(wallets.map((a) => ataOf(a, mint)));
  const units = [...atas, await feeVaultTokenPda(mint)].reduce((sum, a) => sum + tokenBalance(w, a), 0n);
  return { sol, units };
}

async function lifecycle(usdc: boolean, orderDesc: number, page?: number) {
  const w = await potWorld();
  const a = ask(w, { usdc, orderDesc });
  const stake = usdc ? 10n * USD : 10n ** 9n;
  const baker = () => (usdc ? usdcBaker(w) : fundedWallet(w, 1_000n));
  const [b0, b1, b2, b3, sponsor] = [await baker(), await baker(), await baker(), await baker(), await baker()];
  const wallets = [w.creator.address, b0.address, b1.address, b2.address, b3.address, sponsor.address];
  const before = await total(w, wallets, [], usdc ? w.mint : undefined);
  const o = await openPot(w, a);
  expectOk(o.sent);
  const payer = w.creator.address;
  const accounts = [o.pot, o.vault, o.cake, o.question];

  expectOk(await send(w, [await potAddPrizeIx(w, sponsor, o, 500n)]));
  expectOk(await send(w, [await potAddPrizeIx(w, w.creator, o, 20n)]));
  // The baselines, in the price grace after the opening; then the first half of the entry period: full weight.
  const from = [60_000n * E8, 100n * E8, 3_000n * E8];
  expectOk((await recordAll(w, o, 0, from)).sent);
  // A join past the knee, later, weighs less.
  expectOk(await joinPot(w, b0, o, 0, stake));
  expectOk(await joinPot(w, b1, o, 1, 2n * stake, { turbo: stake }));
  expectOk(await joinPot(w, b2, o, 2, stake));
  expectOk(await joinPot(w, b0, o, 1, stake));
  later(w, 5n * 86_400n);
  const lateAt = now(w.client);
  const period = [readPot(w, o.pot).opens_at as bigint, readPot(w, o.pot).entries_close_at as bigint] as const;
  expectOk(await joinPot(w, b3, o, 1, 3n * stake));
  expectOk(await joinPot(w, b3, o, 0, stake));
  const bakers = [b0, b1, b2, b3].map((b) => b.address);
  const entries = await entriesOf(w, o, bakers);
  const joins = await Promise.all(entries.flatMap((e) => [P.potJoinPda(e.entry, 0)]));

  // BTC +5%, SOL +10%, ETH -2%: SOL (answer 1) rises most, ETH (answer 2) falls most.
  setTime(w.client, (readPot(w, o.pot).deadline_at as bigint) + 30n);
  expectOk((await recordAll(w, o, 1, [63_000n * E8, 110n * E8, 2_940n * E8])).sent);
  expectOk(await send(w, [cakeResolveIx(o.cake, o.pot)]));
  expectOk(await send(w, [await potConfirmIx(w.team, o.pot)]));
  const log = await settleAll(w, o, bakers, { page, sponsors: [sponsor.address, w.creator.address], payer });
  const after = await total(w, wallets, accounts, usdc ? w.mint : undefined);
  return { w, o, log, before, after, entries, joins, bakers, wallets, accounts, lateAt, period };
}

describe("pot settle", () => {
  for (const usdc of [false, true]) {
    for (const orderDesc of [0, 1]) {
      const name = `${usdc ? "USDC" : "SOL"}, which ${orderDesc ? "falls" : "rises"} most`;
      test(`${name}: tallied, finalized, settled and closed to the last unit`, async () => {
        const { w, o, log, before, after, entries, joins } = await lifecycle(usdc, orderDesc, 1);
        for (const account of [...[o.pot, o.vault, o.cake, o.question], ...entries.map((e) => e.entry), ...joins]) {
          expect(gone(w, account)).toBe(true);
        }
        if (usdc) expect(gone(w, o.tokenVault)).toBe(true);
        // Every lamport has a named payee: the rents, the opening, the prizes, the entries, the fee vault.
        expect(after.sol).toBe(before.sol);
        expect(after.units).toBe(before.units);
        expect(log.map((r) => r.label).slice(-1)).toEqual(["pot_close"]);
        const finalized = log.find((r) => r.label === "pot_finalize")!.sent.events[0]!;
        expect([finalized.name, finalized.data.settle_mode, finalized.data.backstop]).toEqual([
          "PotFinalized",
          0,
          false,
        ]);
        expect(finalized.data.winners).toBe(orderDesc ? 0b100 : 0b010);
      });
    }
  }

  test("the winners' payouts weigh by time: an early dollar receives more than a late one", async () => {
    const { log, bakers, lateAt, period } = await lifecycle(false, 0);
    const paid = (baker: Address, answer: number) =>
      log
        .flatMap((r) => r.sent.events)
        .filter((e) => e.name === "PotEntrySettled" && e.data.baker === baker && e.data.answer === answer)
        .map((e) => e.data.paid as bigint)[0]!;
    // b0 put 1 on SOL at the opening (weight 10,000); b3 put 3 on it at day 5 of 6, on the plateau curve's slope.
    const [opens, close] = period;
    const [span, t] = [close - opens, lateAt - opens];
    const weight = t <= span / 2n ? 10_000n : 500n + (9_500n * (span - t)) / (span - span / 2n);
    const [early, late] = [paid(bakers[0]!, 1), paid(bakers[3]!, 1)];
    const ratio = (late * 10_000n) / (3n * early);
    expect(ratio >= weight - 2n && ratio <= weight + 2n).toBe(true);
    expect(weight < 4_000n && weight > 3_000n).toBe(true);
    // A wallet on the losing answer is paid nothing but its rents back (b2 on ETH).
    expect(paid(bakers[2]!, 2)).toBe(0n);
  });
});
