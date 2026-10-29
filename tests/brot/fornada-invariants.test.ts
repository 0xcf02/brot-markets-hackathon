/**
 * Purpose: the Fornada pot's invariants on random runs on the binary (V5-PROGRAM-SPEC 1.0.9 sections 5.15 and 8;
 *          Sprint 30), from a seed of its own (`0x5EED_3032`), apart from the campaigns' randomized test so its stream
 *          and its `MUST_REACH` cases stay as they are: a series of Fornadas, each over 3 to 5 house campaigns, with 0 to
 *          6 tickets of random picks and stakes, legs YES, NO or voided, the rollover cap set or not, the legs recorded
 *          in one call or two, tickets paid in random order and each tried twice, and every rollover closed into the
 *          next Fornada of the series. After each step the vault holds its rent and exactly what the books hold; at each
 *          close, what came in (the stakes and the rollover received) equals what went out (payouts and refunds, the fee,
 *          the house share, the rollover sent and the dust swept), each payout the SDK's mirror's, nothing paid twice,
 *          the dust under the number of tickets paid. Runs after the SBF build.
 * Version: 0.1.0
 * Sprint:  30 (the Fornada)
 */
import { describe, expect, test } from "bun:test";
import type { Address, KeyPairSigner } from "@solana/kit";

import { decodeFornada, fornadaSettlementOf, ticketOwed } from "@brot/sdk/read";

import { DEFAULT_FORNADA_LIMITS, DEFAULT_LIMITS } from "./flows";
import * as K from "./fornada-kit";
import * as I from "./instructions";
import * as P from "./program";
import { accountData, balance, expectError, expectOk, rentFor, send, type World } from "./setup";

/** The 64-bit linear congruential generator of the vector files. */
class Lcg {
  constructor(private state: bigint) {}
  below(n: number): number {
    this.state = (this.state * 6_364_136_223_846_793_005n + 1_442_695_040_888_963_407n) & ((1n << 64n) - 1n);
    return Number((this.state >> 11n) % BigInt(n));
  }
}

type Bought = { baker: KeyPairSigner; index: number; combo: number; stake: bigint };
const sdk = (w: World, at: Address) => decodeFornada({ owner: P.PROGRAM_ID, data: accountData(w, at) });

/** The vault holds its rent and exactly what the books still hold (I1′ for the Fornada, I15). */
function vaultMatchesBooks(w: World, fornada: Address, vault: Address) {
  const f = sdk(w, fornada);
  const settled = f.status === 1;
  const held = f.stakesTotal + f.rolloverIn - (settled ? f.fee + f.houseShare : 0n) - f.paidOut;
  expect(balance(w, vault)).toBe(rentFor(w, 0) + held);
}

describe("the Fornada pot's invariants", () => {
  test("a random series of Fornadas: books exact, nothing paid twice, every outcome reached", async () => {
    const rng = new Lcg(0x5eed_3032n);
    const w = await K.fornadaWorld();
    const feeVault = await P.feeVaultPda();
    const reached = new Set<string>();
    let previous: { fornada: Address; rollover: bigint; vault: Address; dust: bigint } | null = null;
    for (let round = 0; round < 24; round++) {
      const cap = rng.below(3) === 0 ? BigInt(rng.below(400_000_000)) + 1n : 0n;
      expectOk(
        await send(w, [
          await I.setLimitsIx(w.admin, DEFAULT_LIMITS, { ...DEFAULT_FORNADA_LIMITS, rollover_cap_lamports: cap }),
        ]),
      );
      const legs = await K.openLegs(w, 3 + rng.below(3));
      const made = await K.created(w, legs, { series: 1n });
      // The previous Fornada's rollover moves into this one: what it sent is what this one received.
      if (previous) {
        const before = balance(w, made.vault);
        const next = previous.rollover > 0n ? made.fornada : undefined;
        const closed = expectOk(await send(w, [await K.closeIx(previous.fornada, w.opener.address, next)]));
        expect(balance(w, made.vault) - before).toBe(previous.rollover);
        expect(closed.events[0].data).toMatchObject({ rollover_sent: previous.rollover, dust_swept: previous.dust });
        expect(K.gone(w, previous.fornada) && K.gone(w, previous.vault)).toBe(true);
      }
      const stored = sdk(w, made.fornada);
      const tickets: Bought[] = [];
      for (let t = 0, count = rng.below(7); t < count; t++) {
        const baker = w.bakers[rng.below(w.bakers.length)];
        const index = tickets.filter((x) => x.baker === baker).length;
        const picks = legs.map(() => rng.below(2));
        const stake = stored.minStake + BigInt(rng.below(Number(stored.maxStake - stored.minStake) + 1));
        await K.bought(w, baker, made.fornada, legs, { index, picks, stake });
        const combo = picks.reduce((c, pick, leg) => (pick === P.Side.Yes ? c | (1 << leg) : c), 0);
        tickets.push({ baker, index, combo, stake });
        vaultMatchesBooks(w, made.fornada, made.vault);
      }
      // The legs final: one time in six all voided; otherwise each YES, NO or (one time in five) voided.
      const allVoid = rng.below(6) === 0;
      for (const leg of legs) {
        const draw = rng.below(10);
        K.finalLeg(w, leg, allVoid || draw < 2 ? P.Outcome.Void : draw < 6 ? P.Outcome.Yes : P.Outcome.No);
      }
      const split = rng.below(2) === 0 ? 1 : legs.length;
      const feeBefore = balance(w, feeVault);
      if (split < legs.length) expectOk(await send(w, [await K.settleIx(made.fornada, legs.slice(0, split))]));
      const rest = split < legs.length ? legs.slice(split) : legs;
      expectOk(await send(w, [await K.settleIx(made.fornada, rest)]));
      const f = sdk(w, made.fornada);
      // The cap is the Fornada's own, copied from the config at its creation [FD 2026-10-29].
      expect(f.rolloverCap).toBe(cap);
      const model = fornadaSettlementOf({ ...f, outcome: 0 });
      expect([f.outcome, f.fee, f.houseShare, f.payoutPool, f.rolloverOut]).toEqual([
        ...[model.outcome, model.fee, model.houseShare, model.payoutPool, model.rolloverOut],
      ]);
      expect(balance(w, feeVault) - feeBefore).toBe(f.fee + f.houseShare);
      vaultMatchesBooks(w, made.fornada, made.vault);
      reached.add(["", "winners", "no-winner", "all-void"][f.outcome]);
      if (f.outcome === 2 && f.payoutPool > 0n) reached.add("cap-refund");
      // Tickets paid in random order, each tried twice: the second finds it closed and moves nothing.
      let paid = 0n;
      let count = 0;
      for (let i = tickets.length - 1; i > 0; i--) {
        const j = rng.below(i + 1);
        [tickets[i], tickets[j]] = [tickets[j], tickets[i]];
      }
      for (const t of tickets) {
        const owed = ticketOwed(sdk(w, made.fornada), t) ?? -1n;
        const before = balance(w, t.baker.address);
        const done = expectOk(await send(w, [await K.settleTicketIx(made.fornada, t.baker.address, t.index)]));
        const data = done.events[0].data;
        expect(data.payout).toBe(owed);
        expect(balance(w, t.baker.address) - before).toBe(owed + (data.rent_returned as bigint));
        expectError(await send(w, [await K.settleTicketIx(made.fornada, t.baker.address, t.index)]), "AlreadySettled");
        paid += owed;
        count += data.eligible ? 1 : 0;
        vaultMatchesBooks(w, made.fornada, made.vault);
      }
      // In equals out, the dust below the tickets paid; the books' dust is what the close will sweep.
      const dust = f.payoutPool - paid;
      expect(dust >= 0n && (dust < BigInt(Math.max(count, 1)) || f.payoutPool === 0n)).toBe(true);
      expect(f.stakesTotal + f.rolloverIn).toBe(paid + f.fee + f.houseShare + f.rolloverOut + dust);
      previous = { fornada: made.fornada, rollover: f.rolloverOut, vault: made.vault, dust };
    }
    for (const label of ["winners", "no-winner", "all-void", "cap-refund"])
      expect([label, reached.has(label)]).toEqual([label, true]);
  }, 120_000);
});
