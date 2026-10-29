/**
 * Purpose: the permissionless settlement instructions, built by the Codama client with every program
 *          address derived here: finalize, the late-join tally, an entry's payout, the creator share, the
 *          fee, the prize, the close and the sweep (TP 3.4.3, 3.4.5). Any wallet may send each one; the
 *          program chooses every amount and destination.
 * Version: 0.1.2 (Sprint 27: `settle_entry`'s fee vault; 0.1.1, Sprint 24: the close takes the question marker)
 * Sprint:  05 (SDK); 24; 27
 */
import { AccountRole, type Address, type Instruction } from "@solana/kit";

import {
  getCloseCampaignInstruction,
  getCollectFeeInstruction,
  getFinalizeCampaignInstruction,
  getSettleCreatorShareInstruction,
  getSettleEntryInstruction,
  getSettlePrizeInstruction,
  getSweepFeesInstruction,
  getTallyLateJoinsInstruction,
} from "../../idl/generated/instructions";
import { configAddress, entryAddress, feeVaultAddress, joinAddress, vaultAddress } from "../../read/pdas";
import { ataAddress, campaignTail, feeVaultToken, plainTail, withAccounts, type Usdc } from "./token-tail";

/** A campaign's `question` when it stores none: the zero address. */
const NO_QUESTION = "11111111111111111111111111111111";

/** `finalize_campaign`: the snapshot, once the review window has ended. */
export async function buildFinalizeCampaign(a: { campaign: Address }): Promise<Instruction> {
  return getFinalizeCampaignInstruction({ campaign: a.campaign, config: await configAddress() });
}

/**
 * `tally_late_joins`: closes a baker's `Join` accounts `from..to` (index order, the entry's
 * `joins_tallied..join_count`), passed after the five listed slots.
 */
export async function buildTallyLateJoins(a: {
  campaign: Address;
  baker: Address;
  from: number;
  to: number;
}): Promise<Instruction> {
  if (!(a.from < a.to)) throw new RangeError("at least one join per tally");
  const ix = getTallyLateJoinsInstruction({
    campaign: a.campaign,
    entry: await entryAddress(a.campaign, a.baker),
    baker: a.baker,
  });
  const joins = [];
  for (let index = a.from; index < a.to; index++) joins.push(await joinAddress(a.campaign, a.baker, index));
  return { ...ix, accounts: [...ix.accounts, ...joins.map((join) => ({ address: join, role: AccountRole.WRITABLE }))] };
}

/**
 * `settle_entry`: pays one entry to its stored baker and closes it, rent back to the baker. Since Sprint 27 it carries
 * the fee vault, which takes the voucher principal of a refunded part (V5-PROGRAM-SPEC section 5.8, I20); every entry
 * passes it, voucher-funded or not.
 */
export async function buildSettleEntry(a: {
  campaign: Address;
  baker: Address;
  /** Sprint 29: a USDC campaign's mint; the baker's ATA unless `bakerToken` names another account it owns. */
  usdc?: Usdc;
  bakerToken?: Address;
}): Promise<Instruction> {
  const ix = getSettleEntryInstruction({
    entry: await entryAddress(a.campaign, a.baker),
    campaign: a.campaign,
    vault: await vaultAddress(a.campaign),
    baker: a.baker,
    feeVault: await feeVaultAddress(),
  });
  if (!a.usdc) return ix;
  const baker = a.bakerToken ?? (await ataAddress(a.baker, a.usdc.mint));
  return withAccounts(ix, await campaignTail(a.usdc, a.campaign, [baker, await feeVaultToken()]));
}

/** `settle_creator_share`: the creator's share, once, to the stored creator. */
export async function buildSettleCreatorShare(a: {
  campaign: Address;
  creator: Address;
  /** Sprint 29: the campaign's stored co-creator, when it has one; a USDC campaign's mint. */
  coCreator?: Address;
  usdc?: Usdc;
}): Promise<Instruction> {
  const ix = getSettleCreatorShareInstruction({
    campaign: a.campaign,
    vault: await vaultAddress(a.campaign),
    creator: a.creator,
  });
  const co = a.coCreator ? [{ address: a.coCreator, role: AccountRole.WRITABLE }] : [];
  const atas = a.usdc ? [a.creator, ...(a.coCreator ? [a.coCreator] : [])] : [];
  const owners = await Promise.all(atas.map((owner) => ataAddress(owner, a.usdc!.mint)));
  const tail = a.usdc ? await campaignTail(a.usdc, a.campaign, owners) : [];
  return withAccounts(ix, [...co, ...tail]);
}

/** `collect_fee`: what Brot keeps, to the fee vault. */
export async function buildCollectFee(a: { campaign: Address; usdc?: Usdc }): Promise<Instruction> {
  const ix = getCollectFeeInstruction({
    campaign: a.campaign,
    vault: await vaultAddress(a.campaign),
    feeVault: await feeVaultAddress(),
  });
  if (!a.usdc) return ix;
  return withAccounts(ix, await campaignTail(a.usdc, a.campaign, [await feeVaultToken()]));
}

/** `settle_prize`: the prize back to whoever opened, in `OneSided` and `Refund` (the flag only in `Split`). */
export async function buildSettlePrize(a: {
  campaign: Address;
  recipient: Address;
  usdc?: Usdc;
  recipientToken?: Address;
}): Promise<Instruction> {
  const ix = getSettlePrizeInstruction({
    campaign: a.campaign,
    vault: await vaultAddress(a.campaign),
    recipient: a.recipient,
  });
  if (!a.usdc) return ix;
  const to = a.recipientToken ?? (await ataAddress(a.recipient, a.usdc.mint));
  return withAccounts(ix, await campaignTail(a.usdc, a.campaign, [to]));
}

/**
 * `close_campaign`: the rent of the campaign, its vault and its question marker back to the stored rent payer, dust and
 * surplus to the fee vault (Sprint 24). `question` is the campaign's stored `question`, as decoded, always passed so
 * no caller fills the slot by accident: a campaign opened before Sprint 24 stores none (the zero address) and the
 * program does not read the slot, so a zero `question` puts the campaign's own address there.
 */
export async function buildCloseCampaign(a: {
  campaign: Address;
  rentPayer: Address;
  question: Address;
  usdc?: Usdc;
}): Promise<Instruction> {
  const ix = getCloseCampaignInstruction({
    campaign: a.campaign,
    vault: await vaultAddress(a.campaign),
    question: a.question === NO_QUESTION ? a.campaign : a.question,
    rentPayer: a.rentPayer,
    feeVault: await feeVaultAddress(),
  });
  if (!a.usdc) return ix;
  return withAccounts(ix, await campaignTail(a.usdc, a.campaign, [await feeVaultToken()]));
}

/** `sweep_fees`: the fee vault above its rent minimum, to `GlobalConfig.fee_recipient` only. */
export async function buildSweepFees(a: {
  feeRecipient: Address;
  /** Sprint 29: sweeps the fee vault's USDC instead, to the recipient's ATA unless `recipientToken` is given. */
  usdc?: Usdc;
  recipientToken?: Address;
}): Promise<Instruction> {
  const ix = getSweepFeesInstruction({
    config: await configAddress(),
    feeVault: await feeVaultAddress(),
    feeRecipient: a.feeRecipient,
  });
  if (!a.usdc) return ix;
  const to = a.recipientToken ?? (await ataAddress(a.feeRecipient, a.usdc.mint));
  return withAccounts(ix, plainTail(a.usdc, [await feeVaultToken(), to]));
}
