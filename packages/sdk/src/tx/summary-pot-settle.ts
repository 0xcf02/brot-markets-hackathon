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
import { TAIL } from "./summary-pot-settle-words";
import { findPdaSync, tailShapeProblem } from "./summary-vault";

export { settleText } from "./summary-pot-settle-words";

type Meta = { address: Address; role: AccountRole };
type Slots = Record<string, { address: string }>;
/** What the screen read (the same shape as ./summary-pot.ts's `PotCtx`, kept here so the two files do not import each other). */
type PotCtx = { pots?: ReadonlyMap<string, Pot> };

export const POT_SETTLE: readonly B[] = [
  B.PotTally,
  B.PotGuessRecount,
  B.PotFinalize,
  B.PotSettleEntry,
  B.PotCollectFee,
  B.PotSettleCreatorShare,
  B.PotSettlePrize,
  B.PotSettleSponsorPrize,
  B.PotClose,
];

/**
 * The most join accounts this summary allows one tally: a bound of the client's, not the program's (it has none) and not one
 * transaction's: a transaction holds 1,232 bytes and each account costs 33 of them (its key and its index), so with the six
 * named accounts, the signer, the programs and the blockhash about 20 joins fit. The keeper sends fewer joins per tally.
 */
export const POT_TALLY_JOINS_MAX = 40;
const TAKES = "it carries accounts the instruction does not take";
const utf8 = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));
const key = (at: string) => getAddressEncoder().encode(at as Address) as Uint8Array;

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

const u32 = (n: number) => Uint8Array.of(n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255);
const joinAt = (entry: string, i: number) => findPdaSync([utf8(SEEDS.potJoin), key(entry), u32(i)]);
/** How far into an entry's joins a tally's first join is looked for when the pot was not read (its `join_count` bounds it when it was). */
const JOIN_SCAN = 1_024;

/**
 * Why the tally's join accounts are not a run of this entry's own join records (`["pot_join", entry, index]`, consecutive from
 * some index), or `null`: the program checks each PDA, the summary says it too, so nothing else is trusted.
 */
function joinsProblem(entry: string, joins: readonly Meta[], ctx: PotCtx, pot: string): string | null {
  const bound = Math.min(JOIN_SCAN, ctx.pots?.get(pot)?.joinCount ?? JOIN_SCAN);
  let start = -1;
  for (let i = 0; i < Math.max(bound, 1) && start < 0; i++) if (joinAt(entry, i) === joins[0]!.address) start = i;
  if (start < 0) return `the tally's first join account is not one of ${entry}'s join records`;
  const off = joins.findIndex((m, k) => m.address !== joinAt(entry, start + k));
  return off < 0 ? null : `the tally's join account ${off + 1} is not the entry's join record ${start + off}`;
}

/** Why the accounts after a settlement instruction's own are not what it takes; `null` when they are. */
export function settleExtras(type: B, a: Slots, extra: readonly Meta[], ctx: PotCtx): string | null {
  if (type === B.PotTally && extra.length === 0) {
    // Sprint 52: a guess pot's recount pass counts an entry already tallied with no join account; any other pot is JoinAccountsMismatch.
    const read = ctx.pots?.get(a.pot.address);
    return read !== undefined && read.guessState !== 0
      ? null
      : "a tally with no join account is a typed guess's recount pass: it is trusted only on a pot the screen read as one";
  }
  if (type === B.PotTally)
    return extra.length >= 1 &&
      extra.length <= POT_TALLY_JOINS_MAX &&
      extra.every((m) => m.role === AccountRole.WRITABLE)
      ? joinsProblem(a.potEntry.address, extra, ctx, a.pot.address)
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
  if (mint !== read.mint) return `the token tail's mint is not the pot's (${read.mint})`;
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
