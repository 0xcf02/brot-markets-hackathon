/**
 * Purpose: the pot's tally, snapshot, payments and close in the LiteSVM tests (QUESTION-FORMATS-SPEC 1.0.5 sections 5.1
 *          and 7.2; instructions 68 and 70 to 76), each built by hand from interface.rs's slots, so the tests hold the
 *          program and not a builder; and a driver that takes a resolved pot through all of them, checking the books
 *          against the vault (I25) after every instruction and every lamport or unit to a named payee at the end.
 * Version: 0.1.0
 * Sprint:  50 (the pot's tally, snapshot, payments and close)
 */
import type { Address, Instruction, KeyPairSigner } from "@solana/kit";

import { data, eventSlots, ix, ro, rw } from "./instructions";
import * as P from "./program";
import { entryOf, held } from "./questions-pot-flow";
import { readPot, readPotEntry, type PotAt } from "./questions-pot-kit";
import { balance, expectOk, send, type Sent, type World } from "./setup";
import { ataOf, feeVaultTokenPda, tokenBalance, vaultTokenPda } from "./usdc-kit";
import type { UsdcWorld } from "./usdc-support";

const exists = (w: World, at: Address) => {
  const account = w.client.svm.getAccount(at);
  return account.exists && account.data.length > 0;
};

/** `pot_tally` (68): the entry's joins from index `from`, `count` of them. */
export async function potTallyIx(at: PotAt, entry: Address, baker: Address, from: number, count: number) {
  const joins = await Promise.all(Array.from({ length: count }, (_, i) => P.potJoinPda(entry, from + i)));
  return ix([rw(at.pot), ro(at.cake), rw(entry), rw(baker), ...eventSlots(), ...joins.map(rw)], data(68));
}

/** `pot_finalize` (70). */
export async function potFinalizeIx(at: PotAt) {
  return ix([rw(at.pot), rw(await P.configPda()), ro(at.cake), ...eventSlots()], data(70));
}

/** A USDC payout's tail: the token program, the mint, the pot's token vault and the wallet's ATA. */
async function payTail(w: UsdcWorld, at: PotAt, wallet: Address) {
  return [ro(P.SPL_TOKEN_PROGRAM_ID), ro(w.mint), rw(at.tokenVault), rw(await ataOf(wallet, w.mint))];
}

const isUsdc = (w: World, at: PotAt) => readPot(w, at.pot).currency === 1;

/** `pot_settle_entry` (71); `escrows` are the escrow slots after a USDC tail (the System Program, the fee vault, then each). */
export async function settleEntryIx(w: UsdcWorld, at: PotAt, baker: Address, answer: number, escrows: Address[] = []) {
  const entry = await P.potEntryPda(at.pot, baker, answer);
  const feeVault = await P.feeVaultPda();
  const tail = isUsdc(w, at) ? [...(await payTail(w, at, baker)), rw(await feeVaultTokenPda(w.mint))] : [];
  const slots = escrows.length ? [ro(P.SYSTEM_PROGRAM_ID), rw(feeVault), ...escrows.map(rw)] : [];
  return ix(
    [rw(entry), rw(at.pot), rw(at.vault), rw(baker), rw(feeVault), ...eventSlots(), ...tail, ...slots],
    data(71),
  );
}

/** `pot_collect_fee` (72). */
export async function collectFeeIx(w: UsdcWorld, at: PotAt) {
  const feeVault = await P.feeVaultPda();
  const tail = isUsdc(w, at)
    ? [ro(P.SPL_TOKEN_PROGRAM_ID), ro(w.mint), rw(at.tokenVault), rw(await feeVaultTokenPda(w.mint))]
    : [];
  return ix([rw(at.pot), rw(at.vault), rw(feeVault), ...eventSlots(), ...tail], data(72));
}

async function toWallet(w: UsdcWorld, at: PotAt, number: number, wallet: Address, escrows: Address[]) {
  const tail = isUsdc(w, at) ? await payTail(w, at, wallet) : [];
  const slots = escrows.length ? [ro(P.SYSTEM_PROGRAM_ID), rw(await P.feeVaultPda()), ...escrows.map(rw)] : [];
  return ix([rw(at.pot), rw(at.vault), rw(wallet), ...eventSlots(), ...tail, ...slots], data(number));
}

/** `pot_settle_creator_share` (73), `pot_settle_prize` (74), `pot_settle_sponsor_prize` (75). */
export const shareIx = (w: UsdcWorld, at: PotAt, creator: Address, escrows: Address[] = []) =>
  toWallet(w, at, 73, creator, escrows);
export const prizeIx = (w: UsdcWorld, at: PotAt, recipient: Address, escrows: Address[] = []) =>
  toWallet(w, at, 74, recipient, escrows);
export const sponsorPrizeIx = (w: UsdcWorld, at: PotAt, sponsor: Address, escrows: Address[] = []) =>
  toWallet(w, at, 75, sponsor, escrows);

/** `pot_close` (76). */
export async function potCloseIx(w: UsdcWorld, at: PotAt, rentPayer: Address) {
  const feeVault = await P.feeVaultPda();
  const tail = isUsdc(w, at)
    ? [ro(P.SPL_TOKEN_PROGRAM_ID), ro(w.mint), rw(at.tokenVault), rw(await feeVaultTokenPda(w.mint))]
    : [];
  return ix(
    [rw(at.pot), rw(at.vault), rw(at.cake), rw(at.question), rw(rentPayer), rw(feeVault), ...eventSlots(), ...tail],
    data(76),
  );
}

/** Every baker's entry of the pot, found among the wallets given and the answers `0..answers`. */
export async function entriesOf(w: World, at: PotAt, bakers: Address[]) {
  const answers = readPot(w, at.pot).answer_count as number;
  const found: { baker: Address; answer: number; entry: Address }[] = [];
  for (const baker of bakers) {
    for (let answer = 0; answer < answers; answer++) {
      const { entry } = await entryOf(w, at.pot, baker, answer);
      if (exists(w, entry)) found.push({ baker, answer, entry });
    }
  }
  return found;
}

/** The units or lamports a wallet holds in the pot's currency. */
export const holds = async (w: UsdcWorld, at: PotAt, wallet: Address) =>
  isUsdc(w, at) ? tokenBalance(w, await ataOf(wallet, w.mint)) : balance(w, wallet);

/** The fee vault's holding in the pot's currency. */
export const feeHolds = async (w: UsdcWorld, at: PotAt) =>
  isUsdc(w, at) ? tokenBalance(w, await feeVaultTokenPda(w.mint)) : balance(w, await P.feeVaultPda());

/** A void's reasons that are the house's failure (`MissedWindow`, `StaleFeed`, `TeamHouseFailure`, `ExponentChanged`). */
const HOUSE_FAILURE = new Set([1, 3, 4, 9]);

/** What Brot keeps of a settled pot, by the stored mode (the kit's own oracle, written apart from `settle_books.rs`). */
export function keptOf(p: Record<string, any>): bigint {
  const opening = p.opening_fee as bigint;
  if (p.settle_mode === 0 || p.settle_mode === 2) {
    const share = p.origin === 2 ? (p.snapshot.share as bigint) : 0n;
    return (
      (p.snapshot.fee as bigint) - (p.share_from_fee as bigint) + opening + share + (p.snapshot.turbo_fee as bigint)
    );
  }
  if (p.settle_mode === 1) return (p.one_sided_fees as bigint) + opening;
  return HOUSE_FAILURE.has(p.void_reason) ? 0n : opening;
}

/** What the opening prize's settlement returns: the prize, and the opening fee after a house failure. */
export function openingBack(p: Record<string, any>): bigint {
  if (p.settle_mode === 0) return 0n;
  const house = p.settle_mode === 3 && HOUSE_FAILURE.has(p.void_reason);
  return (p.prize_lamports as bigint) + (house ? (p.opening_fee as bigint) : 0n);
}

/** What the books say has left the vault: the entries, the share, the voucher principal, the Turbo, the fee, the prizes. */
export function booksOut(p: Record<string, any>): bigint {
  const parts = [
    p.snapshot.paid_out,
    p.voucher_to_fee,
    p.snapshot.turbo_paid_out,
    p.fee_collected ? keptOf(p) : 0n,
    p.prize_settled ? openingBack(p) : 0n,
    p.sponsor_prize_returned,
    p.sponsor_brot_returned,
  ] as bigint[];
  return parts.reduce((sum, part) => sum + part, 0n);
}

/** I25 after any instruction of the settlement: the vault holds exactly `booked_in − booked_out`. */
export const booksEqualVaultAfter = (w: World, at: PotAt) => {
  const p = readPot(w, at.pot);
  return held(w, at) === (p.snapshot.booked_in as bigint) - booksOut(p);
};

export type Run = { sent: Extract<Sent, { ok: true }>; label: string };

/** Sends `instructions` one by one, each expected to succeed with the books equal to the vault after it (I25). */
export async function stepBooks(w: UsdcWorld, at: PotAt, label: string, instruction: Instruction, log: Run[]) {
  const sent = expectOk(await send(w, [instruction]));
  if (exists(w, at.pot) && !booksEqualVaultAfter(w, at)) throw new Error(`${label}: the books differ from the vault`);
  log.push({ sent, label });
  return sent;
}

/**
 * Tallies (in pages of `page` joins, entries in the order given), finalizes, settles every entry, collects the fee, pays
 * the share and the prize and each prize holder, and closes the pot. Returns what each step sent.
 */
export async function settleAll(
  w: UsdcWorld,
  at: PotAt,
  bakers: Address[],
  o: {
    page?: number;
    sponsors?: Address[];
    payer: Address;
    tally?: "before" | "after" | "never";
    stopBeforeClose?: boolean;
    cancelled?: boolean;
  },
) {
  const log: Run[] = [];
  const entries = await entriesOf(w, at, bakers);
  const tally = async () => {
    for (const e of entries) {
      const total = Number(readPotEntry(w, e.entry).join_count);
      for (let from = 0; from < total; from += o.page ?? total) {
        const count = Math.min(o.page ?? total, total - from);
        await stepBooks(w, at, "pot_tally", await potTallyIx(at, e.entry, e.baker, from, count), log);
      }
    }
  };
  const when = o.tally ?? "before";
  if (!o.cancelled) {
    if (when === "before") await tally();
    await stepBooks(w, at, "pot_finalize", await potFinalizeIx(at), log);
    if (when === "after") await tally();
    for (const e of entries) {
      await stepBooks(w, at, "pot_settle_entry", await settleEntryIx(w, at, e.baker, e.answer), log);
    }
  }
  await stepBooks(w, at, "pot_collect_fee", await collectFeeIx(w, at), log);
  const pot = readPot(w, at.pot);
  if (pot.creator_share_settled === 0 && (pot.snapshot.share as bigint) > 0n) {
    await stepBooks(w, at, "pot_settle_creator_share", await shareIx(w, at, pot.creator), log);
  }
  await stepBooks(w, at, "pot_settle_prize", await prizeIx(w, at, pot.creator), log);
  for (const sponsor of o.sponsors ?? []) {
    await stepBooks(w, at, "pot_settle_sponsor_prize", await sponsorPrizeIx(w, at, sponsor), log);
  }
  if (!o.stopBeforeClose) await stepBooks(w, at, "pot_close", await potCloseIx(w, at, o.payer), log);
  return log;
}

/** A closed account is the System Program's and empty, or never there. */
export const gone = (w: World, a: Address) => {
  const account = w.client.svm.getAccount(a);
  return !account.exists || account.data.length === 0;
};

/** Everything the wallets, the accounts and the fee vault hold: SOL, and for a USDC pot the units in the ATAs. */
export async function total(w: UsdcWorld, wallets: Address[], accounts: Address[], usdc: boolean) {
  const sol = [...wallets, ...accounts, await P.feeVaultPda()].reduce((sum, a) => sum + balance(w, a), 0n);
  if (!usdc) return { sol, units: 0n };
  const atas = await Promise.all(wallets.map((a) => ataOf(a, w.mint)));
  const units = [...atas, await feeVaultTokenPda(w.mint)].reduce((sum, a) => sum + tokenBalance(w, a), 0n);
  return { sol, units };
}

export { held, vaultTokenPda };
