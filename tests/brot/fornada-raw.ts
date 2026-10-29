/**
 * Purpose: the kit's raw builders of the Fornada's five instructions (Sprint 30): the shape
 *          programs/brot-markets/src/instructions/interface.rs lists, built without the SDK, so the SDK's builders and
 *          the Codama client are compared with them (tests/sdk/builders.test.ts, ./codama-spike.test.ts, ./idl.test.ts).
 *          ./fornada-kit.ts re-exports them.
 * Version: 0.1.0
 * Sprint:  30 (the Fornada)
 */
import type { Address, Instruction, TransactionSigner } from "@solana/kit";

import { data, ix, ro, rw, signer } from "./instructions";
import { encode } from "./layouts";
import * as P from "./program";

const events = [ro(P.EVENT_AUTHORITY), ro(P.PROGRAM_ID)];

/** The arguments of `fornada_create` and `fornada_buy_ticket` (instructions/fornada/*.rs). */
export const FORNADA_CREATE_ARGS = [
  ["id", "u64"],
  ["series", "u64"],
] as const;
export const FORNADA_BUY_ARGS = [
  ["index", "u32"],
  ["picks", { bytes: 5 }],
  ["stake", "u64"],
] as const;

/** `fornada_create(id, series)`, each leg's campaign (writable) and metric account after the listed slots. */
export async function rawCreateIx(
  opener: TransactionSigner,
  id: bigint,
  series: bigint,
  legs: readonly { campaign: Address; metricAccount: Address }[],
) {
  const fornada = await P.fornadaPda(id);
  const bytes = encode(FORNADA_CREATE_ARGS, { id, series });
  const slots = [signer(opener, true), ro(await P.configPda()), rw(fornada), rw(await P.fornadaVaultPda(fornada))];
  const pairs = legs.flatMap((leg) => [rw(leg.campaign), ro(leg.metricAccount)]);
  const tail = [ro(P.SOL_USD_ACCOUNT), ro(P.SYSTEM_PROGRAM_ID), ...events, ...pairs];
  return ix([...slots, ...tail], data(P.IX.FORNADA_CREATE, bytes));
}

/** `fornada_buy_ticket(index, picks, stake)`, each leg's campaign and metric account after the listed slots. */
export async function rawBuyIx(
  baker: TransactionSigner,
  fornada: Address,
  t: { index: number; picks: Uint8Array; stake: bigint },
  legs: readonly { campaign: Address; metricAccount: Address }[],
): Promise<Instruction> {
  const ticket = await P.ticketPda(fornada, baker.address, t.index);
  const slots = [signer(baker, true), ro(await P.configPda()), rw(fornada), rw(await P.fornadaVaultPda(fornada))];
  const after = legs.flatMap((leg) => [ro(leg.campaign), ro(leg.metricAccount)]);
  const all = [...slots, rw(ticket), ro(P.SYSTEM_PROGRAM_ID), ...events, ...after];
  return ix(all, data(P.IX.FORNADA_BUY_TICKET, encode(FORNADA_BUY_ARGS, t)));
}

/** `fornada_settle`, the legs to record after the listed slots. */
export async function rawSettleIx(fornada: Address, legs: readonly Address[]) {
  const slots = [rw(fornada), rw(await P.fornadaVaultPda(fornada)), rw(await P.feeVaultPda())];
  return ix([...slots, ...events, ...legs.map(rw)], data(P.IX.FORNADA_SETTLE));
}

/** `fornada_settle_ticket` of `baker`'s ticket `index`. */
export async function rawSettleTicketIx(fornada: Address, baker: Address, index: number) {
  const ticket = await P.ticketPda(fornada, baker, index);
  const slots = [rw(ticket), rw(fornada), rw(await P.fornadaVaultPda(fornada)), rw(baker)];
  return ix([...slots, ...events], data(P.IX.FORNADA_SETTLE_TICKET));
}

/**
 * `fornada_close`, the next Fornada and its vault after the listed slots when it rolls over, and on the admin's route
 * the config and the admin signing [FD 2026-10-29].
 */
export async function rawCloseIx(fornada: Address, rentPayer: Address, next?: Address, admin?: TransactionSigner) {
  const slots = [rw(fornada), rw(await P.fornadaVaultPda(fornada)), rw(rentPayer), rw(await P.feeVaultPda())];
  const route = admin ? [ro(await P.configPda()), signer(admin)] : [];
  const after = next ? [rw(next), rw(await P.fornadaVaultPda(next)), ...route] : [];
  return ix([...slots, ...events, ...after], data(P.IX.FORNADA_CLOSE));
}
