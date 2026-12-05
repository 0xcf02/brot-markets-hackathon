/**
 * Purpose: a pot's tally, snapshot and settlement (QUESTION-FORMATS-SPEC 1.0.5 sections 5.1 and 7.2 to 7.5), built by
 *          the Codama client from the Shank IDL with every program address derived here: `pot_tally` (68), `pot_finalize`
 *          (70), `pot_settle_entry` (71), `pot_collect_fee` (72), `pot_settle_creator_share` (73), `pot_settle_prize`
 *          (74), `pot_settle_sponsor_prize` (75) and `pot_close` (76). Any wallet may send each one; the program chooses
 *          every amount and every destination. `pot_guess_recount` (69) is Sprint 52's (the typed guess). The devnet
 *          build's instructions only (read/clusters.ts).
 * Version: 0.1.0
 * Sprint:  50 (lane qw: the pot's settlement builders)
 *
 * A USDC pot adds a token tail after the listed slots, in the program's order (`interface.rs`): the token program, the
 * mint, the pot's token vault, then the instruction's own token accounts (a baker's, the creator's or the fee vault's),
 * and the escrow slots of a recipient whose account is frozen or given away (Sprint 29b: the payout moves into the
 * recipient's escrow, "we cannot lock a campaign because of one wallet"). A builder checks nothing a program rule
 * decides (A-10).
 */
import { AccountRole, type Address, type Instruction } from "@solana/kit";

import {
  getPotCloseInstruction,
  getPotCollectFeeInstruction,
  getPotFinalizeInstruction,
  getPotGuessRecountInstruction,
  getPotSettleCreatorShareInstruction,
  getPotSettleEntryInstruction,
  getPotSettlePrizeInstruction,
  getPotSettleSponsorPrizeInstruction,
  getPotTallyInstruction,
} from "../../idl/generated/instructions";
import { configAddress, feeVaultAddress, questionAddress } from "../../read/pdas";
import { potCakeAddress, potEntryAddress, potJoinAddress, potVaultAddress } from "../../read/pdas-questions";
import { ataAddress, campaignTail, escrowSlots, feeVaultToken, withAccounts, type Usdc } from "./token-tail";

/**
 * `pot_tally`: closes the joins `from..to` of one entry (a baker's answer), in index order, after the listed slots. A guess pot's
 * RECOUNT pass counts an entry already tallied with no join account (`recount: true`, `from` and `to` zero): any other pot with no
 * join is `JoinAccountsMismatch`.
 */
export async function buildPotTally(a: {
  pot: Address;
  baker: Address;
  answer: number;
  /** The entry's `joins_tallied` and the end of the page (`join_count` at most): at least one join per call. */
  from: number;
  to: number;
  /** A recount pass of a guess pot (Sprint 52): the entry's joins were all read already, so none is passed. */
  recount?: boolean;
}): Promise<Instruction> {
  if (a.recount) {
    if (a.from !== 0 || a.to !== 0) throw new RangeError("a recount tally passes no join");
  } else if (!Number.isInteger(a.from) || !Number.isInteger(a.to) || a.from < 0 || !(a.from < a.to))
    throw new RangeError("at least one join per tally");
  const potEntry = await potEntryAddress(a.pot, a.baker, a.answer);
  const ix = getPotTallyInstruction({
    pot: a.pot,
    cake: await potCakeAddress(a.pot),
    potEntry,
    baker: a.baker,
  });
  const joins: Address[] = [];
  for (let index = a.from; index < a.to; index++) joins.push(await potJoinAddress(potEntry, index));
  return withAccounts(
    ix,
    joins.map((address) => ({ address, role: AccountRole.WRITABLE })),
  );
}

/**
 * `pot_guess_recount` (69): any wallet, after a complete radius pass failed (`Pot.guessState` 2) while the pot is in review or contested:
 * starts the next pass at the caller's claim `radius` beside the program's own median of the distances still possible (the pair pass,
 * Sprint 53). The claim is tried only when it is a distance of the grid strictly inside the bracket the failed passes left and is not
 * the median; otherwise the pass carries the median alone, so a wrong or hostile claim never costs more than `floor(log2(distances)) + 1`
 * passes in all and a right one ends it at that pass. REQUIRED: a caller that has no claim says so with `0n`, which is no distance.
 * Afterwards every entry is tallied again with `buildPotTally({ ..., recount: true })`.
 */
export async function buildPotGuessRecount(a: { pot: Address; radius: bigint }): Promise<Instruction> {
  if (a.radius < 0n) throw new RangeError("a claimed radius is a distance: zero or more");
  return getPotGuessRecountInstruction({ pot: a.pot, cake: await potCakeAddress(a.pot), radius: a.radius });
}

/** `pot_finalize`: the snapshot, once the question is final and every entry is tallied (or the 30-day backstop). */
export async function buildPotFinalize(a: { pot: Address }): Promise<Instruction> {
  return getPotFinalizeInstruction({ pot: a.pot, config: await configAddress(), cake: await potCakeAddress(a.pot) });
}

/** The slots a payout to one recipient adds after its tail: its escrow when the recipient's account is held. */
const held = (escrow: boolean | undefined, who: Address) => (escrow ? [who] : []);

/**
 * `pot_settle_entry`: pays one entry to its stored baker and closes it, the rent back to the baker; a refunded part's
 * voucher principal goes to the fee vault. A USDC pot: `[token program, mint, token vault, the baker's token account,
 * the fee vault's token account]`, then the escrow slots.
 */
export async function buildPotSettleEntry(a: {
  pot: Address;
  baker: Address;
  answer: number;
  usdc?: Usdc;
  /** The baker's USDC account is frozen or given away: the payout moves into its escrow. */
  escrow?: boolean;
}): Promise<Instruction> {
  const ix = getPotSettleEntryInstruction({
    potEntry: await potEntryAddress(a.pot, a.baker, a.answer),
    pot: a.pot,
    potVault: await potVaultAddress(a.pot),
    baker: a.baker,
    feeVault: await feeVaultAddress(),
  });
  if (!a.usdc) return ix;
  const own = [await ataAddress(a.baker, a.usdc.mint), await feeVaultToken(a.usdc.mint)];
  const tail = await campaignTail(a.usdc, a.pot, own);
  return withAccounts(ix, [...tail, ...(await escrowSlots(a.pot, a.usdc.mint, held(a.escrow, a.baker)))]);
}

/** `pot_collect_fee`: Brot's fee, a house pot's share and the Turbo fee, to the fee vault. A USDC pot: the fee vault's account. */
export async function buildPotCollectFee(a: { pot: Address; usdc?: Usdc }): Promise<Instruction> {
  const ix = getPotCollectFeeInstruction({
    pot: a.pot,
    potVault: await potVaultAddress(a.pot),
    feeVault: await feeVaultAddress(),
  });
  if (!a.usdc) return ix;
  return withAccounts(ix, await campaignTail(a.usdc, a.pot, [await feeVaultToken(a.usdc.mint)]));
}

/** One payout to the pot's stored creator or a sponsor: the tail and the escrow slots of `recipient`. */
async function toOne(a: { pot: Address; recipient: Address; usdc?: Usdc; escrow?: boolean }) {
  if (!a.usdc) return [];
  const tail = await campaignTail(a.usdc, a.pot, [await ataAddress(a.recipient, a.usdc.mint)]);
  return [...tail, ...(await escrowSlots(a.pot, a.usdc.mint, held(a.escrow, a.recipient)))];
}

/** `pot_settle_creator_share`: the creator's share, once, to the stored creator only. */
export async function buildPotSettleCreatorShare(a: {
  pot: Address;
  creator: Address;
  usdc?: Usdc;
  escrow?: boolean;
}): Promise<Instruction> {
  const ix = getPotSettleCreatorShareInstruction({
    pot: a.pot,
    potVault: await potVaultAddress(a.pot),
    creator: a.creator,
  });
  return withAccounts(ix, await toOne({ ...a, recipient: a.creator }));
}

/** `pot_settle_prize`: the opening prize into the split or back to whoever opened (with the opening fee on a house failure). */
export async function buildPotSettlePrize(a: {
  pot: Address;
  recipient: Address;
  usdc?: Usdc;
  escrow?: boolean;
}): Promise<Instruction> {
  const ix = getPotSettlePrizeInstruction({
    pot: a.pot,
    potVault: await potVaultAddress(a.pot),
    recipient: a.recipient,
  });
  return withAccounts(ix, await toOne(a));
}

/** `pot_settle_sponsor_prize`: one booked sponsor prize (a sponsor's place, or the creator's own), found by its key. */
export async function buildPotSettleSponsorPrize(a: {
  pot: Address;
  sponsor: Address;
  usdc?: Usdc;
  escrow?: boolean;
}): Promise<Instruction> {
  const ix = getPotSettleSponsorPrizeInstruction({
    pot: a.pot,
    potVault: await potVaultAddress(a.pot),
    sponsor: a.sponsor,
  });
  return withAccounts(ix, await toOne({ ...a, recipient: a.sponsor }));
}

/**
 * `pot_close`: the pot, its vault, its Cake and its question marker, once everything is settled: the four rents to the
 * stored rent payer, the dust to the fee vault. `question` is the pot's stored `question` and `rentPayer` its stored
 * `payer`, as decoded. A USDC pot: `[token program, mint, token vault, the fee vault's token account]`.
 */
export async function buildPotClose(a: {
  pot: Address;
  rentPayer: Address;
  /** The pot's stored question marker; left out, the marker of `questionKey`. */
  question?: Address;
  questionKey?: Uint8Array;
  usdc?: Usdc;
}): Promise<Instruction> {
  const marker = a.question ?? (a.questionKey ? await questionAddress(a.questionKey) : undefined);
  if (!marker) throw new RangeError("the pot's question marker, or its question key, is needed");
  const ix = getPotCloseInstruction({
    pot: a.pot,
    potVault: await potVaultAddress(a.pot),
    cake: await potCakeAddress(a.pot),
    question: marker,
    rentPayer: a.rentPayer,
    feeVault: await feeVaultAddress(),
  });
  if (!a.usdc) return ix;
  return withAccounts(ix, await campaignTail(a.usdc, a.pot, [await feeVaultToken(a.usdc.mint)]));
}
