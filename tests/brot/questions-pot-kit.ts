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
import { ataOf, vaultTokenPda } from "./usdc-kit";
import { USD, type UsdcWorld } from "./usdc-support";

export const ZERO = address("11111111111111111111111111111111");
export const WEEK = 7n * P.DAY;
export const E8 = 100_000_000n;
/** This build's one pair: F4 on Pyth prices. The three devnet feeds with fixtures, in ascending feed id order. */
export const CHOICE = ["BTC", "SOL", "ETH"] as const;
export const FIXTURE = { BTC: "pyth-btc-usd-devnet", SOL: "pyth-sol-usd-devnet", ETH: "pyth-eth-usd-devnet" } as const;

/** The cake world with F4 on beside F2 and F3 (or the `formats` bits given), Pyth prices public unless asked. */
export const potWorld = (o: { public?: boolean; formats?: number } = {}) =>
  cakeWorld({
    formats: o.formats ?? (1 << Format.OverUnder) | (1 << Format.Duel) | (1 << Format.MultipleChoice),
    ...o,
  });

/** A pot question as a test names it: F4 on the three feeds by default. */
export type PotAsk = {
  format?: number;
  feeds?: readonly (keyof typeof FEEDS)[];
  /** Raw subject arguments in place of `feeds` (a refusal's). */
  subjects?: Record<string, number>[];
  deadlineAt: bigint;
  usdc?: boolean;
  orderDesc?: number;
  values?: bigint[];
  epochStart?: bigint;
  answerCount?: number;
  subjectCount?: number;
  operators?: Address[];
};

const subjectsOf = (a: PotAsk) =>
  a.subjects ?? (a.feeds ?? CHOICE).map((f) => ({ source: Source.PythPrice, feed_index: FEEDS[f].index }));

/** `PotQuestion` (206 bytes) of `a`. */
export function questionOf(a: PotAsk) {
  const named = subjectsOf(a);
  return {
    format: a.format ?? Format.MultipleChoice,
    subject_count: a.subjectCount ?? named.length,
    answer_count: a.answerCount ?? named.length,
    content: {
      deadline_at: a.deadlineAt,
      epoch_start: a.epochStart ?? 0n,
      epoch_end: 0n,
      order_desc: a.orderDesc ?? 0,
      values: Array.from({ length: 8 }, (_, i) => a.values?.[i] ?? 0n),
    },
    subjects: Array.from({ length: 10 }, (_, i) => named[i] ?? {}),
  };
}

/** The formats of the pot's family by their numbers (the Rust `Format`); `Format` of the Cake kit stops at F4. */
export const PotFormat = { MultipleChoice: 2, Ranges: 3, Race: 4, When: 5, HowMany: 6, Ranking: 7, Guess: 8 } as const;
/** The pot formats measured from a baseline: their opening enters the hash (section 4.1). */
const FROM_BASELINE: number[] = [PotFormat.MultipleChoice, PotFormat.HowMany, PotFormat.Ranking];

/** The compact content's `values` as the canonical content holds them: targets for a race, a guess's three, bounds. */
function valuesOf(format: number, v: bigint[] = []) {
  const at = (i: number) => v[i] ?? 0n;
  if (format === PotFormat.Race) return { targets: [0, 1, 2, 3].map(at) };
  if (format === PotFormat.Guess) return { guess_min: at(0), guess_max: at(1), guess_step: at(2) };
  return { bounds: [0, 1, 2, 3, 4, 5, 6].map(at), threshold: at(7) };
}

/**
 * The kit's oracle of the pot's content hash: the head, `opens_at` on the 300 s grid for a format measured from a
 * baseline (F4, F10, F11) and zero for a level format, the deadline, the canonical content's rest, ten stored
 * subjects.
 */
export function potHashOf(a: PotAsk, at: bigint): Uint8Array {
  const feeds = a.feeds ?? CHOICE;
  const format = a.format ?? Format.MultipleChoice;
  const opensAt = at - (((at % 60n) + 60n) % 60n);
  const content = encode(CAKE_CONTENT, {
    opens_at: opensAt,
    deadline_at: a.deadlineAt,
    epoch_start: a.epochStart ?? 0n,
    currency: a.usdc ? 1 : 0,
    order_desc: a.orderDesc ?? 0,
    ...valuesOf(format, a.values),
  });
  const head = new Uint8Array(16);
  const view = new DataView(head.buffer);
  view.setBigInt64(0, FROM_BASELINE.includes(format) ? onGrid(opensAt) : 0n, true);
  view.setBigInt64(8, a.deadlineAt, true);
  const hash = createHash("sha256")
    .update(Uint8Array.of(format, feeds.length, a.answerCount ?? feeds.length))
    .update(head)
    .update(content.subarray(16));
  for (let i = 0; i < 10; i++) {
    const feed = feeds[i];
    const stored = feed
      ? encode(CAKE_SUBJECT, { source: Source.PythPrice, account: ZERO, feed_id: feedBytes(FEEDS[feed].id) })
      : new Uint8Array(68);
    hash.update(stored);
  }
  return new Uint8Array(hash.digest());
}

/** The pot's question key: `sha256("pot", content_hash, currency)`. */
export const potKeyOf = (a: PotAsk, at: bigint) =>
  new Uint8Array(
    createHash("sha256")
      .update(new TextEncoder().encode("pot"))
      .update(potHashOf(a, at))
      .update(Uint8Array.of(a.usdc ? 1 : 0))
      .digest(),
  );

/** Every address of the pot `a` opened at `at` makes. */
export async function potAddresses(a: PotAsk, at: bigint) {
  const key = potKeyOf(a, at);
  const pot = await P.potPda(key);
  return {
    key,
    pot,
    vault: await P.potVaultPda(pot),
    cake: await P.cakePda(pot),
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
export { addressBytes };
