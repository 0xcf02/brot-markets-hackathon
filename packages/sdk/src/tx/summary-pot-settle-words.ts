/**
 * Purpose: the words of a pot's tally, snapshot and settlement, from the very bytes signed (QUESTION-FORMATS-SPEC 1.0.5
 *          sections 5.1 and 7.2 to 7.5; Sprint 50's 68 and 70 to 76), split from ./summary-pot-settle.ts (which holds the
 *          accounts each takes): who is paid from the pot's vault, the program choosing every amount, what a closed or
 *          never-opened or frozen USDC account of the recipient does (the payout is sent to the recipient's escrow of the pot,
 *          which escrow_release pays out later: nothing stays held, decision C reversed by lane qp), and what a creator's cancel keeps of a sponsor's prize.
 * Version: 0.1.0 (Sprint 50's fix round: the held payout, the rent of a tally's joins, the snapshot's three modes, a cancel's
 *          prize)
 * Sprint:  50 (lane qw: the pot's settlement)
 *
 * [PROP] Every sentence here is this lane's proposal, for Ronaldo's approval (the session log lists them verbatim).
 */
import { BrotMarketsInstruction as B } from "../idl/generated/programs";
import { Origin, VoidReason } from "../idl/generated/types";
import type { Pot } from "../idl/generated/accounts";
import { Currency } from "../read/constants";

type Meta = { address: string };
type Slots = Record<string, { address: string }>;
type PotCtx = { pots?: ReadonlyMap<string, Pot> };

/** The token tail's length, by instruction (`interface.rs`): the program, the mint, the pot's token vault, then the move's own. */
export const TAIL: Partial<Record<B, number>> = {
  [B.PotSettleEntry]: 5,
  [B.PotCollectFee]: 4,
  [B.PotSettleCreatorShare]: 4,
  [B.PotSettlePrize]: 4,
  [B.PotSettleSponsorPrize]: 4,
  [B.PotClose]: 4,
};

const unit = (usdc: boolean) => (usdc ? "USDC" : "SOL");

/** Said where a USDC payout may go to the escrow: the recipient's own token account is closed, frozen or was never opened. */
const HOLD =
  "; if its USDC account is closed, frozen or was never opened, the payout is sent to its escrow of this pot, which escrow_release pays out later";

/** What a sponsor's prize gets back after a void: Brot's part only where the program returns it (never after a paid pot's cancel). */
function sponsorBack(read: Pot | undefined): string {
  if (read === undefined)
    return "with Brot's part of it back after a void, but not after the creator's cancel of a pot that was paid to open";
  return read.voidReason === VoidReason.CreatorCancelled && read.origin !== Origin.House
    ? "its pot part only: the creator's cancel of a pot that was paid to open keeps Brot's part"
    : "with Brot's part of it back after a void";
}

/** The words of a pot tally, snapshot or settlement, from the bytes; `usdc` when the screen read the pot as USDC. */
export function settleText(
  type: B,
  a: Slots,
  extra: readonly Meta[],
  ctx: PotCtx,
  d: Record<string, any> = {},
): string {
  const pot = a.pot.address;
  const read = ctx.pots?.get(pot);
  const usdc = read?.currency === Currency.Usdc;
  const vault = usdc ? "token vault" : "vault";
  const escrowed = usdc && extra.length > (TAIL[type] ?? 0);
  // Where the pot may be in USDC (read as USDC, or not read at all) a payout can be held; a SOL pot's cannot.
  const holds = read === undefined || usdc ? HOLD : "";
  const held = (who: string) =>
    escrowed
      ? `; ${who}'s token account is frozen or no longer its own, so the payout goes to its escrow ${extra[(TAIL[type] ?? 0) + 2]!.address}, which escrow_release pays out later`
      : holds;
  switch (type) {
    case B.PotGuessRecount:
      return `Start the next radius pass of pot ${pot}, if its last pass of the typed guess failed: the program tries its own radius (the middle of the distances still possible) and, beside it, the radius this call claims${d.radius === undefined ? "" : ` (${d.radius}, a distance from the measured value in the question's own units)`} when that is one of the distances the question's grid has and lies strictly inside what is still possible and is not that middle one; it clears the pass's sums, and every entry is then tallied again with no join account; nothing is paid, and a pot whose radius stays unconfirmed 30 days after its question became final settles every entry whole`;
    case B.PotTally:
      if (extra.length === 0)
        return `Count the entry ${a.potEntry.address} of pot ${pot} in the typed guess's next radius pass: its early money is added to the pass's sums at its distance from the measured value, with no join record read again; nothing is paid`;
      return `Tally ${extra.length} join record${extra.length === 1 ? "" : "s"} of ${a.baker.address}'s entry ${a.potEntry.address} in pot ${pot}, once its question is final and its Cake ${a.cake.address} is resolved: each join's amount and its weight are read and added to the pot's books, and each join's account is closed with its rent held by the entry until it is paid; nothing is paid`;
    case B.PotFinalize:
      return `Take the snapshot of pot ${pot} once its question is final and every entry is tallied: the winners are read from its Cake ${a.cake.address}, and the program fixes Brot's fee, the creator's share and each entry's payout (a split of the prize pool by weight; when every entry is on one answer, each entry's money back less the 1% fee; when no entry is on the winning answer, the money back less Brot's fee and the creator's share, with the opening prize going back too); thirty days after the question became final, with no tally, it settles every entry whole instead; nothing is paid yet`;
    case B.PotSettleEntry:
      return `Pay entry ${a.potEntry.address} of pot ${pot} from its ${vault} to its stored baker ${a.baker.address}, what the snapshot says it is owed in ${unit(usdc)} (its weighted share of the prize pool, or its money back), and close it, its rent going to the baker; the principal of a refunded voucher goes to Brot's fee vault ${a.feeVault.address} instead of the baker${held(a.baker.address)}`;
    case B.PotCollectFee:
      return `Move what Brot keeps from pot ${pot} (its share of the losing answers, a house pot's creator share, the Turbo fee and an opening fee kept) from its ${vault} to Brot's fee vault ${a.feeVault.address}: the program chooses the amount, and nobody else is paid`;
    case B.PotSettleCreatorShare:
      return `Pay the creator's share of pot ${pot} once, from its ${vault} to the stored creator ${a.creator.address} only (a house pot's share is Brot's and moves with its fee); on a SOL pot opened by its own creator, a share its empty wallet cannot take is reserved and paid with the rents when the pot closes${held(a.creator.address)}`;
    case B.PotSettlePrize:
      return `Settle the opening prize of pot ${pot}: nothing moves when it was part of the winners' split; otherwise it goes back from its ${vault} to ${a.recipient.address}, who opened it (with the opening fee too after a technical failure)${held(a.recipient.address)}`;
    case B.PotSettleSponsorPrize:
      return `Settle the prize ${a.sponsor.address} added to pot ${pot}: nothing moves when it was part of the winners' split; otherwise it goes back from its ${vault} to ${a.sponsor.address}, ${sponsorBack(read)}${held(a.sponsor.address)}`;
    default:
      return `Close pot ${pot}, its ${vault}, its Cake ${a.cake.address} and its question marker ${a.question.address} once everything is settled: the rents, and a creator's share that was reserved, go to ${a.rentPayer.address}, the dust to Brot's fee vault ${a.feeVault.address}, and the same question may be asked again`;
  }
}
