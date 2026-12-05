/**
 * Purpose: what the LiteSVM tests of the pot share (QUESTION-FORMATS-SPEC 1.0.5 sections 4.1 to 4.3, 5.1 and 8.2): a
 *          USDC world with F4 switched on and Pyth prices public, a pot question as a test names it, the kit's own
 *          oracle of the pot's content hash and question key (node's SHA-256, independent of the program's
 *          `pots/content.rs`), every address of a pot, and its three openings. The joins, the prizes and the review:
 *          ./questions-pot-flow.ts.
 * Version: 0.1.0
 * Sprint:  49 (the pot's accounts, opening, joins and review)
 */
import { createHash } from "node:crypto";

import { address, type Address, type Instruction, type KeyPairSigner } from "@solana/kit";

import { data, eventSlots, ix, ro, rw, signer } from "./instructions";
import { decode, encode } from "./layouts";
import { version } from "./p1-support";
import * as P from "./program";
import { addressBytes, cakeWorld, feedBytes, FEEDS, Format, onGrid, Source } from "./questions-cake-kit";
import { accountData, now, send, type World } from "./setup";
import { HOUSE_POT_OPEN_ARGS, POT_OPEN_ARGS } from "./structs-questions-args";
import { CAKE_CONTENT, CAKE_SUBJECT, POT, POT_ENTRY, POT_JOIN } from "./structs-questions";
import { potKeyOf, ZERO, WEEK, type PotAsk, questionOf } from "./questions-pot-oracle";
import { ataOf, vaultTokenPda } from "./usdc-kit";
import { USD, type UsdcWorld } from "./usdc-support";

/** The cake world with F4 on beside F2 and F3 (or the `formats` bits given), Pyth prices public unless asked. */
export const potWorld = (o: { public?: boolean; formats?: number; sources?: number } = {}) =>
  cakeWorld({
    formats: o.formats ?? (1 << Format.OverUnder) | (1 << Format.Duel) | (1 << Format.MultipleChoice),
    ...o,
  });

/** Every address of the pot `a` opened at `at` makes. */
export async function potAddresses(a: PotAsk, at: bigint) {
  const key = potKeyOf(a, at);
  const pot = await P.potPda(key);
  return {
    key,
    pot,
    vault: await P.potVaultPda(pot),
    cake: await P.potCakePda(pot),
    question: await P.questionPda(key),
    tokenVault: await vaultTokenPda(pot),
  };
}
export type PotAt = Awaited<ReturnType<typeof potAddresses>>;

export type Path = "paid" | "credit" | "house";
export const openerOf = (w: UsdcWorld, path: Path) =>
  path === "paid" ? w.creator : path === "credit" ? w.kol : w.opener;

/** A USDC opening's tail: the token program, the mint, the pot's token vault, and a paid one's payer account. */
async function tail(w: UsdcWorld, a: PotAsk, at: PotAt, payer?: Address) {
  if (!a.usdc) return [];
  const free = [ro(P.SPL_TOKEN_PROGRAM_ID), ro(w.mint), rw(at.tokenVault)];
  return payer ? [...free, rw(await ataOf(payer, w.mint))] : free;
}

export type OpenOver = {
  at?: PotAt;
  opener?: KeyPairSigner;
  tier?: number;
  origin?: number;
  maxLamports?: bigint;
  version?: number;
  currency?: number;
  extra?: Address[];
};

/** `pot_open` (55), paid or by credit, or `house_pot_open` (56), at the addresses of `a` opened now. */
export async function potOpenIx(w: UsdcWorld, a: PotAsk, path: Path = "paid", o: OpenOver = {}): Promise<Instruction> {
  const at = o.at ?? (await potAddresses(a, now(w.client)));
  const opener = o.opener ?? openerOf(w, path);
  const config = await P.configPda();
  const expected_params_version = o.version ?? (await version(w));
  const currency = o.currency ?? (a.usdc ? 1 : 0);
  const created = [rw(at.pot), rw(at.vault), rw(at.cake), rw(at.question)];
  const end = [ro(P.SOL_USD_ACCOUNT), ro(P.SYSTEM_PROGRAM_ID), ...eventSlots(), ...(o.extra ?? []).map(ro)];
  if (path === "house") {
    const operators = a.operators ?? [ZERO, ZERO];
    const args = encode(HOUSE_POT_OPEN_ARGS, { asked: questionOf(a), currency, expected_params_version, operators });
    const accounts = [signer(opener, true), ro(config), ...created, ...end, ...(await tail(w, a, at))];
    return ix(accounts, data(56, args));
  }
  const args = encode(POT_OPEN_ARGS, {
    asked: questionOf(a),
    origin: o.origin ?? (path === "paid" ? P.Origin.Paid : P.Origin.Credit),
    tier: o.tier ?? P.Tier.Loaf,
    currency,
    max_lamports: o.maxLamports ?? (a.usdc ? 500n * USD : 10n * P.SOL),
    expected_params_version,
  });
  const credits = rw(await P.creditsPda(opener.address));
  const payer = path === "paid" ? opener.address : undefined;
  const accounts = [signer(opener, true), rw(config), ...created, credits, ...end, ...(await tail(w, a, at, payer))];
  return ix(accounts, data(55, args));
}

/** Opens the pot of `a` by `path`; returns what was sent and the pot's addresses. */
export async function openPot(w: UsdcWorld, a: PotAsk, path: Path = "paid", o: OpenOver = {}) {
  const at = o.at ?? (await potAddresses(a, now(w.client)));
  const sent = await send(w, [await potOpenIx(w, a, path, { ...o, at })]);
  return { ...at, sent };
}

/** The default question: which of BTC, SOL and ETH rises most in seven days. */
export const ask = (w: World, over: Partial<PotAsk> = {}): PotAsk => ({
  deadlineAt: onGrid(now(w.client) + WEEK),
  ...over,
});

export const readPot = (w: World, pot: Address): Record<string, any> => decode(POT, accountData(w, pot));
export const readPotEntry = (w: World, entry: Address): Record<string, any> => decode(POT_ENTRY, accountData(w, entry));
export const readPotJoin = (w: World, join: Address): Record<string, any> => decode(POT_JOIN, accountData(w, join));
export * from "./questions-pot-oracle";
export { addressBytes };
