/**
 * Purpose: the signed-bytes summary of a pot's tally, snapshot and settlement (QUESTION-FORMATS-SPEC 1.0.5 sections 5.1
 *          and 7.2 to 7.5; Sprint 50's 68 and 70 to 76), in words and in accounts: who is paid from the pot's vault, by
 *          the slots of the bytes (a baker, the stored creator, a sponsor, Brot's fee vault, the rent payer), and exactly
 *          the accounts each takes after its listed ones, nothing else trusted. The tally takes the entry's joins, plain
 *          writable. A USDC pot (read by the screen, never assumed) takes the token tail the program lists: the token
 *          program, the mint, the pot's token vault, then the recipient's own account (derived here) and, for 71, the fee
 *          vault's; and after it, for 71, 73, 74 and 75, either nothing or the escrow slots of a recipient whose account
 *          is frozen or given away (Sprint 29b): the System Program, the fee vault, the recipient's escrow (derived here).
 *          Nobody signs for these amounts: the program chooses each, so the most a signer can lose is nothing.
 * Version: 0.1.0
 * Sprint:  50 (lane qw: the pot's settlement)
 *
 * [PROP] Every sentence here is this lane's proposal, for Ronaldo's approval (the session log lists them verbatim).
 */
import { AccountRole, getAddressEncoder, type Address } from "@solana/kit";

import type { Pot } from "../idl/generated/accounts";
import { BrotMarketsInstruction as B } from "../idl/generated/programs";
import { Currency, SEEDS, SPL_TOKEN_PROGRAM_ID, SYSTEM_PROGRAM_ID } from "../read/constants";
import { ATA_PROGRAM_ID } from "../read/constants-v1";
import { findPdaSync, tailShapeProblem } from "./summary-vault";

type Meta = { address: Address; role: AccountRole };
type Slots = Record<string, { address: string }>;
/** What the screen read (the same shape as ./summary-pot.ts's `PotCtx`, kept here so the two files do not import each other). */
type PotCtx = { pots?: ReadonlyMap<string, Pot> };

export const POT_SETTLE: readonly B[] = [
  B.PotTally,
  B.PotFinalize,
  B.PotSettleEntry,
  B.PotCollectFee,
  B.PotSettleCreatorShare,
  B.PotSettlePrize,
  B.PotSettleSponsorPrize,
  B.PotClose,
];

/** The most join accounts one tally passes: one transaction's worth (a join account per instruction slot). */
export const POT_TALLY_JOINS_MAX = 40;
const TAKES = "it carries accounts the instruction does not take";
const utf8 = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));
const key = (at: string) => getAddressEncoder().encode(at as Address) as Uint8Array;

/** The token tail's length, by instruction (`interface.rs`): the program, the mint, the pot's token vault, then the move's own. */
const TAIL: Partial<Record<B, number>> = {
  [B.PotSettleEntry]: 5,
  [B.PotCollectFee]: 4,
  [B.PotSettleCreatorShare]: 4,
  [B.PotSettlePrize]: 4,
  [B.PotSettleSponsorPrize]: 4,
  [B.PotClose]: 4,
};
/** The slot naming the recipient a payout's escrow and own account belong to (those that pay a wallet). */
const RECIPIENT: Partial<Record<B, string>> = {
  [B.PotSettleEntry]: "baker",
  [B.PotSettleCreatorShare]: "creator",
  [B.PotSettlePrize]: "recipient",
  [B.PotSettleSponsorPrize]: "sponsor",
};

const feeToken = (mint: string) => findPdaSync([utf8(SEEDS.feeVaultToken), key(mint)]);
const ata = (owner: string, mint: string) =>
  findPdaSync([key(owner), key(SPL_TOKEN_PROGRAM_ID), key(mint)], ATA_PROGRAM_ID);

/** Why the escrow slots after a payout's tail are not the recipient's, or `null`. */
function escrowProblem(a: Slots, who: string, slots: readonly Meta[], mint: string): string | null {
  if (slots.length === 0) return null;
  if (slots.length !== 3) return "the escrow slots are the System Program, the fee vault and the recipient's escrow";
  const [sys, fee, escrow] = slots as [Meta, Meta, Meta];
  if (sys.address !== SYSTEM_PROGRAM_ID || sys.role !== AccountRole.READONLY)
    return "the escrow slots do not start with the System Program";
  const vault = findPdaSync([utf8(SEEDS.feeVault)]);
  const expected = findPdaSync([utf8(SEEDS.escrow), key(a.pot.address), key(who), key(mint)]);
  if (fee.role !== AccountRole.WRITABLE || escrow.role !== AccountRole.WRITABLE)
    return "an escrow slot is not plain writable";
  if (fee.address !== vault) return `the escrow slots' second account is not Brot's fee vault (${vault})`;
  return escrow.address === expected
    ? null
    : `the escrow slots' third account is not ${who}'s escrow in this pot (${expected ?? "none derivable"})`;
}

/** Why the accounts after a settlement instruction's own are not what it takes; `null` when they are. */
export function settleExtras(type: B, a: Slots, extra: readonly Meta[], ctx: PotCtx): string | null {
  if (type === B.PotTally)
    return extra.length >= 1 &&
      extra.length <= POT_TALLY_JOINS_MAX &&
      extra.every((m) => m.role === AccountRole.WRITABLE)
      ? null
      : `a tally takes 1 to ${POT_TALLY_JOINS_MAX} join accounts, plain writable, after the listed accounts`;
  const length = TAIL[type];
  if (length === undefined) return extra.length === 0 ? null : TAKES;
  const read = ctx.pots?.get(a.pot.address);
  if (read === undefined)
    return extra.length > 0 ? `${TAKES}: a token tail is trusted only on a pot the screen read as USDC` : null;
  if (read.currency !== Currency.Usdc) return extra.length > 0 ? `${TAKES}: a SOL pot's move takes no account` : null;
  const tail = extra.slice(0, length);
  const shape = tailShapeProblem(tail, length);
  if (shape) return shape;
  const [mint, vault] = [tail[1]!.address, findPdaSync([utf8(SEEDS.vaultToken), key(a.pot.address)])];
  if (vault === null || tail[2]!.address !== vault)
    return `the token tail's third account is not the pot's token vault (${vault ?? "none derivable"})`;
  const who = RECIPIENT[type] ? a[RECIPIENT[type]!]?.address : undefined;
  const own = who ? ata(who, mint) : feeToken(mint);
  const at = tail[3]!.address;
  if (at !== own)
    return who
      ? `the token tail's fourth account is not ${who}'s own USDC account (${own})`
      : `the token tail's fourth account is not Brot's fee vault's token account for this mint (${own})`;
  if (type === B.PotSettleEntry && tail[4]!.address !== feeToken(mint))
    return `the token tail's fifth account is not Brot's fee vault's token account for this mint (${feeToken(mint)})`;
  const rest = extra.slice(length);
  if (who) return escrowProblem(a, who, rest, mint);
  return rest.length === 0 ? null : "a USDC move takes " + length + " token accounts after its own";
}

const unit = (usdc: boolean) => (usdc ? "USDC" : "SOL");

/** The words of a pot tally, snapshot or settlement, from the bytes; `usdc` when the screen read the pot as USDC. */
export function settleText(type: B, a: Slots, extra: readonly Meta[], ctx: PotCtx): string {
  const pot = a.pot.address;
  const read = ctx.pots?.get(pot);
  const usdc = read?.currency === Currency.Usdc;
  const vault = usdc ? "token vault" : "vault";
  const escrowed = usdc && extra.length > (TAIL[type] ?? 0);
  const held = (who: string) =>
    escrowed
      ? `; ${who}'s token account is frozen or no longer its own, so the payout goes to its escrow ${extra[(TAIL[type] ?? 0) + 2]!.address}, which escrow_release pays out later`
      : "";
  switch (type) {
    case B.PotTally:
      return `Tally ${extra.length} join record${extra.length === 1 ? "" : "s"} of ${a.baker.address}'s entry ${a.potEntry.address} in pot ${pot}, once its Cake ${a.cake.address} is resolved: each join's amount and its weight are read and added to the pot's books, and each join's account is closed with its rent going to ${a.baker.address}; nothing is paid`;
    case B.PotFinalize:
      return `Take the snapshot of pot ${pot} once its question is final and every entry is tallied: the winners are read from its Cake ${a.cake.address}, and the program fixes Brot's fee, the creator's share and each entry's payout (a split of the prize pool by weight, one answer's money back, or everything back); thirty days after the question became final, with no tally, it settles every entry whole instead; nothing is paid yet`;
    case B.PotSettleEntry:
      return `Pay entry ${a.potEntry.address} of pot ${pot} from its ${vault} to its stored baker ${a.baker.address}, what the snapshot says it is owed in ${unit(usdc)} (its weighted share of the prize pool, or its money back), and close it, its rent going to the baker; the principal of a refunded voucher goes to Brot's fee vault ${a.feeVault.address} instead of the baker${held(a.baker.address)}`;
    case B.PotCollectFee:
      return `Move what Brot keeps from pot ${pot} (its share of the losing answers, a house pot's creator share, the Turbo fee and an opening fee kept) from its ${vault} to Brot's fee vault ${a.feeVault.address}: the program chooses the amount, and nobody else is paid`;
    case B.PotSettleCreatorShare:
      return `Pay the creator's share of pot ${pot} once, from its ${vault} to the stored creator ${a.creator.address} only (a house pot's share is Brot's and moves with its fee)${held(a.creator.address)}`;
    case B.PotSettlePrize:
      return `Settle the opening prize of pot ${pot}: nothing moves when it was part of the winners' split; otherwise it goes back from its ${vault} to ${a.recipient.address}, who opened it (with the opening fee too after a technical failure)${held(a.recipient.address)}`;
    case B.PotSettleSponsorPrize:
      return `Settle the prize ${a.sponsor.address} added to pot ${pot}: nothing moves when it was part of the winners' split; otherwise it goes back from its ${vault} to ${a.sponsor.address}, with Brot's part of it after a void${held(a.sponsor.address)}`;
    default:
      return `Close pot ${pot}, its ${vault}, its Cake ${a.cake.address} and its question marker ${a.question.address} once everything is settled: the rents go to ${a.rentPayer.address}, the dust to Brot's fee vault ${a.feeVault.address}, and the same question may be asked again`;
  }
}
