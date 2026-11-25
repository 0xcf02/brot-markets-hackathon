/**
 * Purpose: the steps of a pot after its opening in the LiteSVM tests (QUESTION-FORMATS-SPEC 1.0.5 sections 5.1, 7.1,
 *          7.5 and 7.8): the two joins, an added prize, the cancel, the records and the resolution of its Cake, the
 *          review's and the contest's instructions, and the books against the vault (I25), each instruction built by
 *          hand from interface.rs's slots, so the tests hold the program and not a builder.
 * Version: 0.1.0
 * Sprint:  49 (the pot's accounts, opening, joins and review)
 */
import type { Address, Instruction, KeyPairSigner } from "@solana/kit";

import { data, eventSlots, ix, ro, rw, signer } from "./instructions";
import { decode, encode, type Layout } from "./layouts";
import { version } from "./p1-support";
import * as P from "./program";
import { cakeRecordIx, cakeResolveIx, minuteOf, proofsAt } from "./questions-cake-flow";
import { CHOICE, FIXTURE, readPot, readPotEntry, type PotAt } from "./questions-pot-kit";
import { balance, expectOk, rentFor, send, setTime, type World } from "./setup";
import {
  POT_ADD_PRIZE_ARGS,
  POT_DECIDE_ARGS,
  POT_JOIN_ARGS,
  POT_OPEN_CONTEST_ARGS,
  POT_VOID_ARGS,
  POT_VOUCHER_JOIN_ARGS,
} from "./structs-questions-args";
import { ataOf, tokenBalance, vaultTokenPda } from "./usdc-kit";
import type { UsdcWorld } from "./usdc-support";

const exists = (w: World, at: Address) => {
  const account = w.client.svm.getAccount(at);
  return account.exists && account.data.length > 0;
};

/** The baker's entry on `answer` and its next join, with the entry's amount as it stands. */
export async function entryOf(w: World, pot: Address, baker: Address, answer: number) {
  const entry = await P.potEntryPda(pot, baker, answer);
  const stored = exists(w, entry) ? readPotEntry(w, entry) : null;
  const index = stored ? Number(stored.join_count) : 0;
  return { entry, join: await P.potJoinPda(entry, index), total: stored ? (stored.amount as bigint) : 0n, index };
}

export type JoinOver = {
  turbo?: bigint;
  minReturnBps?: number;
  expected?: bigint;
  guess?: bigint;
  cake?: Address;
  vault?: Address;
  entry?: Address;
  join?: Address;
  usdc?: boolean;
};

/** A USDC pot's join tail: the token program, the mint, the pot's token vault, the baker's token account. */
async function tail(w: UsdcWorld, pot: Address, baker: Address, usdc?: boolean) {
  if (!usdc) return [];
  return [ro(P.SPL_TOKEN_PROGRAM_ID), ro(w.mint), rw(await vaultTokenPda(pot)), rw(await ataOf(baker, w.mint))];
}

/** `pot_join` (57). */
export async function potJoinIx(
  w: UsdcWorld,
  baker: KeyPairSigner,
  at: PotAt,
  answer: number,
  amount: bigint,
  o: JoinOver = {},
): Promise<Instruction> {
  const e = await entryOf(w, at.pot, baker.address, answer);
  const usdc = o.usdc ?? readPot(w, at.pot).currency === 1;
  const args = encode(POT_JOIN_ARGS, {
    answer,
    amount,
    min_return_bps: o.minReturnBps ?? 0,
    expected_entry_total: o.expected ?? e.total,
    max_turbo_lamports: o.turbo ?? 0n,
    guess: o.guess ?? 0n,
  });
  const accounts = [
    signer(baker, true),
    ro(await P.configPda()),
    rw(at.pot),
    rw(o.vault ?? at.vault),
    ro(o.cake ?? at.cake),
    rw(o.entry ?? e.entry),
    rw(o.join ?? e.join),
    ro(P.SOL_USD_ACCOUNT),
    ro(P.SYSTEM_PROGRAM_ID),
    ...eventSlots(),
    ...(await tail(w, at.pot, baker.address, usdc)),
  ];
  return ix(accounts, data(57, args));
}

export const joinPot = async (
  w: UsdcWorld,
  baker: KeyPairSigner,
  at: PotAt,
  answer: number,
  amount: bigint,
  o?: JoinOver,
) => send(w, [await potJoinIx(w, baker, at, answer, amount, o)]);

/** `pot_voucher_join` (58) of `baker`'s voucher `nonce`, loaded by `loader`. */
export async function potVoucherJoinIx(
  w: UsdcWorld,
  baker: KeyPairSigner,
  at: PotAt,
  answer: number,
  loader: Address,
  o: JoinOver & { nonce?: bigint } = {},
): Promise<Instruction> {
  const e = await entryOf(w, at.pot, baker.address, answer);
  const voucher = await P.voucherPda(baker.address, o.nonce ?? 0n);
  const usdc = readPot(w, at.pot).currency === 1;
  const args = encode(POT_VOUCHER_JOIN_ARGS, {
    answer,
    min_return_bps: o.minReturnBps ?? 0,
    expected_entry_total: o.expected ?? e.total,
    max_turbo_lamports: o.turbo ?? 0n,
    guess: o.guess ?? 0n,
  });
  const held = usdc ? [rw(await vaultTokenPda(voucher))] : [];
  const accounts = [
    signer(baker, true),
    ro(await P.configPda()),
    rw(at.pot),
    rw(at.vault),
    ro(at.cake),
    rw(e.entry),
    rw(e.join),
    ro(P.SOL_USD_ACCOUNT),
    rw(voucher),
    rw(loader),
    ro(P.SYSTEM_PROGRAM_ID),
    ...eventSlots(),
    ...(await tail(w, at.pot, baker.address, usdc)),
    ...held,
  ];
  return ix(accounts, data(58, args));
}

/** `pot_add_prize` (59): US$`usd` from `sponsor`. */
export async function potAddPrizeIx(
  w: UsdcWorld,
  sponsor: KeyPairSigner,
  at: PotAt,
  usd: bigint,
  o: { max?: bigint; version?: number } = {},
): Promise<Instruction> {
  const usdc = readPot(w, at.pot).currency === 1;
  const args = encode(POT_ADD_PRIZE_ARGS, {
    usd,
    max_lamports: o.max ?? 1n << 62n,
    expected_params_version: o.version ?? (await version(w)),
  });
  const accounts = [
    signer(sponsor, true),
    ro(await P.configPda()),
    rw(at.pot),
    rw(at.vault),
    ro(P.SOL_USD_ACCOUNT),
    ro(P.SYSTEM_PROGRAM_ID),
    ...eventSlots(),
    ...(await tail(w, at.pot, sponsor.address, usdc)),
  ];
  return ix(accounts, data(59, args));
}

const act = async (who: KeyPairSigner, pot: Address, config: "ro" | "rw", bytes: Uint8Array) =>
  ix([signer(who), (config === "rw" ? rw : ro)(await P.configPda()), rw(pot), ...eventSlots()], bytes);

/** 77, 63, 64, 65 and 67. */
export const potCancelIx = (canceller: KeyPairSigner, pot: Address) => act(canceller, pot, "rw", data(77));
export const potConfirmIx = (team: KeyPairSigner, pot: Address) => act(team, pot, "rw", data(63));
export const potVoidIx = (team: KeyPairSigner, pot: Address, reason: number, note = new Uint8Array(32).fill(7)) =>
  act(team, pot, "rw", data(64, encode(POT_VOID_ARGS, { reason, note_hash: note })));
export const potContestIx = (team: KeyPairSigner, pot: Address, stage = 1) =>
  act(team, pot, "ro", data(65, encode(POT_OPEN_CONTEST_ARGS, { stage })));
export const potDecideIx = (
  admin: KeyPairSigner,
  pot: Address,
  decision: number,
  reason: number = P.VoidReason.None,
  note = new Uint8Array(32).fill(9),
) => act(admin, pot, "rw", data(67, encode(POT_DECIDE_ARGS, { decision, void_reason: reason, note_hash: note })));

/** `pot_reread` (66): a page of proofs. */
export const potRereadIx = async (at: PotAt, proofs: Address[] = []) =>
  ix([rw(at.pot), rw(await P.configPda()), ro(at.cake), ...eventSlots(), ...proofs.map(ro)], data(66));

/** K8's proofs of the three feeds at `t`, in subject order. */
export const choiceProofs = (w: World, t: bigint, prices: bigint[], gap?: bigint) =>
  proofsAt(
    w,
    t,
    CHOICE.map((feed, i) => [FIXTURE[feed], prices[i]!] as [string, bigint]),
    gap,
  );

/** Records every subject's baseline (at the pot's opening minute) or measure (at its deadline). */
export async function recordAll(w: World, at: PotAt, what: 0 | 1, prices: bigint[], gap?: bigint) {
  const pot = readPot(w, at.pot);
  const t = what === 0 ? minuteOf(pot.opens_at as bigint) : (pot.deadline_at as bigint);
  const proofs = await choiceProofs(w, t, prices, gap);
  return { sent: await send(w, [cakeRecordIx(at.cake, at.pot, what, 0b111, proofs)]), proofs };
}

/**
 * From an open pot to its review: the baselines, the clock past the deadline, the measures, `cake_resolve`. Returns
 * the proofs, for stage 1's re-read.
 */
export async function resolvePot(w: World, at: PotAt, from: bigint[], to: bigint[]) {
  const baselines = await recordAll(w, at, 0, from);
  expectOk(baselines.sent);
  setTime(w.client, (readPot(w, at.pot).deadline_at as bigint) + 30n);
  const measures = await recordAll(w, at, 1, to);
  expectOk(measures.sent);
  expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
  return [...baselines.proofs, ...measures.proofs];
}

/** What the pot's vault holds beyond its rent: lamports, or units in its token vault. */
export function held(w: World, at: PotAt): bigint {
  if (readPot(w, at.pot).currency === 1) return tokenBalance(w, at.tokenVault);
  return balance(w, at.vault) - rentFor(w, 0);
}

/** I25 after any instruction of this sprint: everything booked in is in the vault, and nothing else. */
export const booksEqualVault = (w: World, at: PotAt) =>
  held(w, at) === (readPot(w, at.pot).snapshot.booked_in as bigint);

/** Rewrites the fields named in `changes` of the account at `at` (a Pot or a PotEntry) in place, a state the program would not write. */
export function patchAccount(w: World, at: Address, layout: Layout, changes: Record<string, unknown>) {
  const account = w.client.svm.getAccount(at);
  if (!account.exists) throw new Error("no account there");
  const data = encode(layout, { ...decode(layout, account.data), ...changes });
  w.client.svm.setAccount({
    address: at,
    data,
    executable: false,
    lamports: account.lamports,
    programAddress: P.PROGRAM_ID,
    space: BigInt(data.length),
  });
}
