/**
 * Purpose: what a finalized pot owes, from the stored Pot and its entries alone (QUESTION-FORMATS-SPEC 1.0.5 sections 7.2
 *          to 7.5, I25), so a page and a keeper say what each settlement will pay before it is sent: an entry's payout and
 *          its Turbo (`potOwed`); what Brot keeps and what each part is (`potKept`); what the opener gets back
 *          (`potOpenerReturn`, `potOpeningReturn`); what each prize returns (`potSponsorReturn`); what the books say has
 *          left the vault and what is still in it (`potBookedOut`, `potVaultHeld`). Mirrors
 *          programs/brot-markets/src/instructions/pots/{entry_pay,settle_books,prize_books}.rs; pinned by
 *          tests/sdk/rust-bodies-pinned-50.ts.
 * Version: 0.1.0
 * Sprint:  50 (lane qw: the pot's settlement in the SDK)
 *
 * The books are the Pot's fields, never the vault's balance (I15): `snapshot.bookedIn` is everything that went in;
 * `bookedOut` is what the entries, the share (inside `paidOut`), the voucher principal, the Turbo, the fee and the
 * prizes have taken out. What is left at close is the split's dust and Brot's prize parts no void returned.
 */
import type { Pot, PotEntry } from "../../idl/generated/accounts";
import { Currency, Origin, Outcome, PotSettleMode, SettleMode } from "../../idl/generated/types";
import { VoidReason } from "../constants";
import { refuse } from "../errors";
import { toU64 } from "./integers";
import { potEntryPayout, type PotEntryPayout } from "./pot-payout";
import { answerBit } from "./pot-sums";
import { potEntryTurbo } from "./pot-turbo";
import { potVoidClass } from "./pot-void";
import { prizeReturn, type PrizeParts } from "./prize";
import { keptOpeningReturn, voidReturn, type OpenerReturn } from "./void";

const add = (a: bigint, b: bigint): bigint => toU64(a + b);
const sumOf = (r: { prize: bigint; opening: bigint }) => add(r.prize, r.opening);

/** An entry's payout and its Turbo (`Owed`). */
export type PotOwed = {
  payout: PotEntryPayout;
  turbo: bigint;
  /** What the baker receives less what it put in of its own money: a voucher's principal is not its own (section 7.6), so a refunded voucher reports zero (`PotEntrySettled.net`). */
  net: bigint;
};

/** What `entry` is paid under the snapshot `p` stores (`owed`): the winners are the Pot's copy of the Cake's. */
export function potOwed(p: Pot, e: PotEntry): PotOwed {
  const mode = p.settleMode;
  const won = (p.winners & answerBit(e.answer)) !== 0;
  const s = p.snapshot;
  const rule = {
    mode,
    weightedRight: s.weightedRight,
    wrong: s.earlyWrong,
    distributable: s.distributable,
    oneSidedFeeBps: p.oneSidedFeeBps,
  };
  const amounts = {
    amount: e.amount,
    late: e.late,
    voucher: e.voucher,
    lateVoucher: e.lateVoucher,
    weighted: e.weighted,
    won,
  };
  const payout = potEntryPayout(rule, amounts, p.firstBaker === e.baker);
  let weightedTurboRight = 0n;
  for (let i = 0; i < 8; i++)
    if ((p.winners & answerBit(i)) !== 0) weightedTurboRight = add(weightedTurboRight, p.books.weightedTurbo[i] ?? 0n);
  const snap = { winning: s.turboRight, losing: s.turboWrong, fee: s.turboFee, distributable: s.turboDistributable };
  const turbo = potEntryTurbo(mode, won, snap, weightedTurboRight, {
    turbo: e.turbo,
    lateTurbo: e.lateTurbo,
    weightedTurbo: e.weightedTurbo,
  });
  // `entered`: the baker's own money, a voucher's principal left out (lane qp's fix round).
  const entered = e.amount - e.voucher + e.turbo;
  return { payout, turbo, net: payout.amount + turbo - entered };
}

/**
 * What the opener gets back and what Brot keeps of the opening, by the mode (`opener_return`): a `Split` none; a
 * `Refund` by the void's class (a house failure returns the opening fee, an outside cause keeps it) or, with no void, the
 * prize back and the fee kept; every other mode returns the prize and keeps the opening fee (`NobodyRight` too, C-2).
 */
export function potOpenerReturn(p: Pot): OpenerReturn {
  const [prize, opening] = [p.prizeLamports, p.openingFee];
  if (p.settleMode === PotSettleMode.Split) return { toOpener: 0n, brotKeeps: 0n };
  if (p.settleMode !== PotSettleMode.Refund) return keptOpeningReturn(prize, opening);
  const voidClass = potVoidClass(p.voidReason);
  return voidClass === null ? keptOpeningReturn(prize, opening) : voidReturn(voidClass, prize, opening);
}

/** What `pot_collect_fee` moves to the fee vault, and its parts (`Kept`). */
export type PotKept = { amount: bigint; opening: bigint; houseShare: bigint; turboFee: bigint };

/** What `pot_collect_fee` moves (`kept`): a `Split` or `NobodyRight` the fee not given to the share, the opening fee, the Turbo's fee and a house pot's whole share; `OneSided` the one-sided fees and the opening fee; a `Refund` what the void leaves Brot. */
export function potKept(p: Pot): PotKept {
  const none = { opening: 0n, houseShare: 0n, turboFee: 0n };
  const opening = p.openingFee;
  switch (p.settleMode) {
    case PotSettleMode.Split:
    case PotSettleMode.NobodyRight: {
      if (p.shareFromFee > p.snapshot.fee) return refuse("MathOverflow");
      const house = p.snapshot.fee - p.shareFromFee;
      const houseShare = p.origin === Origin.House ? p.snapshot.share : 0n;
      const turboFee = p.snapshot.turboFee;
      return { amount: add(add(add(house, opening), houseShare), turboFee), opening, houseShare, turboFee };
    }
    case PotSettleMode.OneSided:
      return { ...none, amount: add(p.oneSidedFees, opening), opening };
    default: {
      const ret = potOpenerReturn(p);
      return { ...none, amount: ret.brotKeeps, opening: ret.brotKeeps };
    }
  }
}

/** What `pot_settle_prize` returns to the opener: the prize, and the opening fee on a house failure (`opening_return`). */
export function potOpeningReturn(p: Pot): { prize: bigint; opening: bigint } {
  const ret = potOpenerReturn(p);
  const prize = ret.toOpener === 0n ? 0n : p.prizeLamports;
  if (ret.toOpener < prize) return refuse("MathOverflow");
  return { prize, opening: ret.toOpener - prize };
}

/** The two parts of the prize at `place`: a sponsor's (0 to 2) or the creator's own (3) (`prize_parts`). */
export function potPrizeParts(p: Pot, place: number): PrizeParts {
  if (place === 3) return { pot: p.creatorPrizeLamports, brot: p.creatorPrizeBrot };
  const s = p.sponsors[place];
  return s === undefined ? refuse("SponsorNotInPot") : { pot: s.amount, brot: s.brotPart };
}

/** What a finalized pot returns of one prize's two parts to its sponsor (`sponsor_return`): nothing in a `Split`. */
export function potSponsorReturn(p: Pot, parts: PrizeParts): PrizeParts {
  const outcome = p.voidReason === VoidReason.None ? Outcome.Yes : Outcome.Void;
  // `NobodyRight` returns prizes as `OneSided` does.
  const mode =
    p.settleMode === PotSettleMode.Split
      ? SettleMode.Split
      : p.settleMode === PotSettleMode.Refund
        ? SettleMode.Refund
        : SettleMode.OneSided;
  return prizeReturn(mode, p.origin, outcome, p.voidReason, parts);
}

/**
 * Whether a creator's SOL share is reserved for `pot_close` instead of paid (`share_for_close`, decision B): a SOL pot whose payer is
 * its creator, to a wallet that holds nothing and would be left below the rent minimum (`wallet_can_take`). Every other payout
 * goes to its wallet or, on a USDC pot, to the wallet's ATA or its escrow.
 */
export function potShareReserved(
  p: Pick<Pot, "currency" | "payer" | "creator">,
  wallet: bigint,
  amount: bigint,
  rentMin: bigint,
): boolean {
  return p.currency === Currency.Sol && p.payer === p.creator && amount > 0n && wallet === 0n && amount < rentMin;
}

/** What the books say has left the pot's vault (`booked_out`): a reserved share is not in it, it stays in the vault until `pot_close`. */
export function potBookedOut(p: Pot): bigint {
  const fee = p.feeCollected !== 0 ? potKept(p).amount : 0n;
  const prize = p.prizeSettled !== 0 ? sumOf(potOpeningReturn(p)) : 0n;
  const parts = [fee, prize, p.voucherToFee, p.sponsorPrizeReturned, p.sponsorBrotReturned, p.snapshot.turboPaidOut];
  return parts.reduce(add, p.snapshot.paidOut);
}

/** What the books still hold in the vault (`held`): `bookedIn − bookedOut`; at close the dust and Brot's prize parts. */
export function potVaultHeld(p: Pot): bigint {
  const out = potBookedOut(p);
  return p.snapshot.bookedIn < out ? refuse("InvariantViolated") : p.snapshot.bookedIn - out;
}
