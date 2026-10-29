/**
 * Purpose: the Fornada's five instructions (V5-PROGRAM-SPEC 1.0.9 sections 4.3 and 5.15, Sprint 30, V1, switched off),
 *          built by the Codama client with every program address derived here: created by the house opener or a team
 *          key over 3 to 5 legs, a ticket bought by a baker, settled leg by leg, a ticket paid, and closed with its
 *          rollover into an open Fornada of its series.
 * Version: 0.2.0 (the review round: the legs with their metric accounts at creation; no config at settlement; the
 *          admin's route at close; `ticketIndexForBuy`)
 * Sprint:  30 (the Fornada)
 *
 * A builder checks nothing a program rule decides (A-10): the program refuses a leg that is not open, a ticket after
 * the close, a stake outside the bounds and a leg not final. Every destination is derived from what the chain stores
 * (the ticket's baker, the Fornada's rent payer, the next Fornada of the series), never an address the caller chooses
 * for the money. The legs follow the listed slots: writable campaigns for the creation and the settlement; each leg's
 * campaign and its metric account, read-only, for a ticket.
 */
import { AccountRole, type Address, type Instruction, type TransactionSigner } from "@solana/kit";

import {
  getFornadaBuyTicketInstruction,
  getFornadaCloseInstruction,
  getFornadaCreateInstruction,
  getFornadaSettleInstruction,
  getFornadaSettleTicketInstruction,
} from "../../idl/generated/instructions";
import { SOL_USD_ACCOUNT, Side } from "../../read/constants";
import { configAddress, feeVaultAddress, fornadaAddress, fornadaVaultAddress, ticketAddress } from "../../read/pdas";
import { withAccounts } from "./token-tail";

const ro = (address: Address) => ({ address, role: AccountRole.READONLY });
const rw = (address: Address) => ({ address, role: AccountRole.WRITABLE });

/** One leg as a ticket reads it: the campaign and its stored `metric_account`. */
export type FornadaLeg = { campaign: Address; metricAccount: Address };

/**
 * `fornada_create`: the house opener or a team key creates Fornada `id` of `series` over `legs` (3 to 5 open
 * campaigns with their stored metric accounts, in the order the picks follow; the join lock reads each); the opener
 * pays the rents of the Fornada and its vault.
 */
export async function buildFornadaCreate(a: {
  opener: TransactionSigner;
  id: bigint;
  series: bigint;
  legs: readonly FornadaLeg[];
}): Promise<Instruction> {
  const fornada = await fornadaAddress(a.id);
  const ix = getFornadaCreateInstruction({
    opener: a.opener,
    config: await configAddress(),
    fornada,
    fornadaVault: await fornadaVaultAddress(fornada),
    solUsdPrice: SOL_USD_ACCOUNT,
    id: a.id,
    series: a.series,
  });
  return withAccounts(
    ix,
    a.legs.flatMap((leg) => [rw(leg.campaign), ro(leg.metricAccount)]),
  );
}

/**
 * The index of a baker's ticket for a buy: the one saved before a first send when this is its retry (as A-9 keeps a
 * join's `expectedEntryTotal`), so a retry whose first send landed is refused (`AlreadyInitialized`) and never buys
 * twice; otherwise the lowest index the baker has not used in this Fornada.
 */
export function ticketIndexForBuy(a: { saved?: number; used: readonly number[] }): number {
  if (a.saved !== undefined) return a.saved;
  let index = 0;
  while (a.used.includes(index)) index += 1;
  return index;
}

/**
 * `fornada_buy_ticket`: `baker` buys its ticket `index` in `fornada` (any number it has not used there), one pick per
 * leg (`Side`), a stake in lamports within the Fornada's stored bounds; `legs` are the Fornada's, in its order.
 */
export async function buildFornadaBuyTicket(a: {
  baker: TransactionSigner;
  fornada: Address;
  index: number;
  picks: readonly Side[];
  stake: bigint;
  legs: readonly FornadaLeg[];
}): Promise<Instruction> {
  const picks = new Uint8Array(5);
  a.picks.slice(0, 5).forEach((pick, leg) => (picks[leg] = pick));
  const ix = getFornadaBuyTicketInstruction({
    baker: a.baker,
    config: await configAddress(),
    fornada: a.fornada,
    fornadaVault: await fornadaVaultAddress(a.fornada),
    ticket: await ticketAddress(a.fornada, a.baker.address, a.index),
    index: a.index,
    picks,
    stake: a.stake,
  });
  return withAccounts(
    ix,
    a.legs.flatMap((leg) => [ro(leg.campaign), ro(leg.metricAccount)]),
  );
}

/**
 * `fornada_settle`: anyone records the final results of `legs` (any of the Fornada's not recorded yet); the call that
 * records the last one settles the Fornada, its fee and house share to the fee vault.
 */
export async function buildFornadaSettle(a: { fornada: Address; legs: readonly Address[] }): Promise<Instruction> {
  const ix = getFornadaSettleInstruction({
    fornada: a.fornada,
    fornadaVault: await fornadaVaultAddress(a.fornada),
    feeVault: await feeVaultAddress(),
  });
  return withAccounts(ix, a.legs.map(rw));
}

/** `fornada_settle_ticket`: anyone pays or refunds `baker`'s ticket `index` in a settled `fornada`, rent included. */
export async function buildFornadaSettleTicket(a: {
  fornada: Address;
  baker: Address;
  index: number;
}): Promise<Instruction> {
  return getFornadaSettleTicketInstruction({
    ticket: await ticketAddress(a.fornada, a.baker, a.index),
    fornada: a.fornada,
    fornadaVault: await fornadaVaultAddress(a.fornada),
    baker: a.baker,
  });
}

/**
 * `fornada_close`: anyone closes a settled `fornada` once every ticket is settled; `rentPayer` is its stored
 * `rent_payer`. With a rollover (`Fornada.rollover_out` above 0), `next` is a Fornada of the same series still
 * selling tickets, created after the source settled, with no leg recorded; or, with `admin` signing a week after the
 * source settled, such a Fornada of another series (a retired series, [FD 2026-10-29]).
 */
export async function buildFornadaClose(a: {
  fornada: Address;
  rentPayer: Address;
  next?: Address;
  admin?: TransactionSigner;
}): Promise<Instruction> {
  const ix = getFornadaCloseInstruction({
    fornada: a.fornada,
    fornadaVault: await fornadaVaultAddress(a.fornada),
    rentPayer: a.rentPayer,
    feeVault: await feeVaultAddress(),
  });
  if (!a.next) return ix;
  const target = [rw(a.next), rw(await fornadaVaultAddress(a.next))];
  if (!a.admin) return withAccounts(ix, target);
  const admin = { address: a.admin.address, role: AccountRole.READONLY_SIGNER, signer: a.admin };
  return withAccounts(ix, [...target, ro(await configAddress()), admin]);
}
