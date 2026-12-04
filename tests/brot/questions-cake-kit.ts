/**
 * Purpose: what the LiteSVM tests of kind 19 (`CakeAnswer`) share (QUESTION-FORMATS-SPEC 1.0.3 sections 4.1, 5.2, 5.3
 *          and 8.2; questions 53, 54 and 55): a USDC world with kind 19 switched on for every origin and F2 and F3 on
 *          (its sources public unless asked), the devnet feed list's indexes, a two-answer question as a test names it,
 *          `cake_create`'s instruction from its compact content, and the kit's own oracle of the content hash and of
 *          kind 19's question key (node's SHA-256), independent of the program's `content.rs`. The openings, records and
 *          releases: ./questions-cake-flow.ts.
 * Version: 0.2.0 (Sprint 47's fix round: the question grid, a pool Cake's hash without its opening and deadline, a
 *          raw feed index)
 * Sprint:  47 (the Cake and kind 19)
 */
import { createHash } from "node:crypto";

import { address, getAddressEncoder, type Address, type TransactionSigner } from "@solana/kit";

import { DEFAULT_LIMITS, DEFAULT_SWITCHES } from "./config-defaults";
import { defaultFormats } from "./formats-kit";
import { grant } from "./free-openings";
import * as I from "./instructions";
import { data, eventSlots, ix, ro, rw, signer } from "./instructions";
import { encode } from "./layouts";
import * as P from "./program";
import { CAKE_CREATE_ARGS } from "./structs-questions-args";
import { CAKE_CONTENT, CAKE_SUBJECT } from "./structs-questions";
import { expectOk, send } from "./setup";
import { usdcWorld, V1_ON, type UsdcWorld } from "./usdc-support";

export const CAKE_KIND = 19;
export const KIND_BIT = 1 << CAKE_KIND;
export const SYSTEM_PROGRAM = address("11111111111111111111111111111111");
/** `Format`: F2 and F3. `SubjectSource`: the three this build's Cakes read. */
export const Format = { OverUnder: 0, Duel: 1, MultipleChoice: 2 } as const;
export const Source = {
  PythPrice: 0,
  StakePoolYield: 1,
  StakePoolSize: 2,
  Clock: 4,
  DbcGraduation: 5,
  DammV2Fees: 6,
  ClmmFees: 8,
  KaminoVaultFees: 11,
  Ledger: 13,
} as const;
export const CakeState = { Open: 0, Resolved: 1, Void: 2 } as const;

/** The devnet build's feed list (`feeds.rs`), the indexes a price subject names. */
export const FEEDS = {
  BTC: { index: 0, id: "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43" },
  ETH: { index: 1, id: "ff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace" },
  PYTH: { index: 2, id: "0bbf28e9a841a1cc788f6a361b17ca072d0ea3098a1e5df1c3922d06719579ff" },
  SOL: { index: 3, id: "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d" },
  USDC: { index: 4, id: "eaa020c61cc479712813461ce153894a96a6c00b21ed0cfc2798d1f9a9e9c94a" },
  USDT: { index: 5, id: "2b89b9dc8fdf9f34709a5b106b472f0f39bb6ca9ce04b0fd7f2e971688e2e53b" },
  WBTC: { index: 9, id: "c9d8b075a5c69303365ae23633d4e085199bf5c520a3b90fed1322a0342ffc33" },
  JITOSOL: { index: 12, id: "67be9f519b95cf24338801051f9a808eff0a578ccb388db73b7f6fe1de019ffb" },
  BONK: { index: 6, id: "72b021217ca3fe68922a19aaf990109cb9d84e9ad004b4d2025ad6f529314419" },
  WIF: { index: 7, id: "4ca4beeca86f0d164160323817a4e42b10010a724c2217c6ee41b54cd4cc61fc" },
  XAU: { index: 17, id: "765d2ba906dbc32ca17cc11f5310a89e9ee1f6420508c63861f2f8ba4ee34bb2" },
} as const;
export const feedBytes = (hex: string) => Uint8Array.from(Buffer.from(hex, "hex"));

/** `values_public`: kind 19 and the three sources public, so any wallet opens them (the tests of the gate clear them). */
export const PUBLIC_CAKE = {
  public_kinds: KIND_BIT,
  public_sources: (1 << Source.PythPrice) | (1 << Source.StakePoolYield) | (1 << Source.StakePoolSize),
};

/** The USDC world with kind 19 on for every origin, F2 and F3 on, its sources public unless `public` is false. */
export async function cakeWorld(o: { public?: boolean; formats?: number; sources?: number } = {}): Promise<UsdcWorld> {
  const w = await usdcWorld();
  const switches = { kinds_enabled: DEFAULT_SWITCHES.kinds_enabled | KIND_BIT, features_enabled: V1_ON };
  expectOk(await send(w, [await I.setSwitchesIx(w.admin, switches)]));
  const limits = { ...DEFAULT_LIMITS, house_kinds: DEFAULT_LIMITS.house_kinds | KIND_BIT };
  expectOk(await send(w, [await I.setLimitsIx(w.admin, limits)]));
  const formats_enabled = o.formats ?? (1 << Format.OverUnder) | (1 << Format.Duel);
  const section = {
    ...defaultFormats(),
    formats_enabled,
    ...(o.public === false ? {} : { ...PUBLIC_CAKE, public_sources: PUBLIC_CAKE.public_sources | (o.sources ?? 0) }),
  };
  expectOk(await send(w, [await I.setFormatsIx(w.admin, section)]));
  expectOk(await grant(w, w.authority, w.kol.address, { loaf: 10 }));
  return w;
}

/** One subject as a test names it: a price by its feed (or a raw list `index`), a pool by its account. */
export type Subject = {
  source: number;
  group?: number;
  feed?: keyof typeof FEEDS;
  index?: number;
  pool?: Address;
  /** A counter's field (Sprint 54): DAMM v2 0 to 3, CLMM 0 or 1. */
  field?: number;
  /** The subject's `direction` byte (zero for a counter: a refusal's case). */
  direction?: number;
};
/** A two-answer question as a test names it (section 8.2's compact content). */
export type CakeAsk = {
  format: number;
  subjects: Subject[];
  deadlineAt: bigint;
  epochStart?: bigint;
  epochEnd?: bigint;
  usdc?: boolean;
  orderDesc?: number;
  line?: bigint;
  operators?: Address[];
  answerCount?: number;
  /** A refusal's cases on a counter duel's content: a gap and a rule hash it must not carry. */
  minGap?: bigint;
  ruleHash?: Uint8Array;
  /** The mint a counter duel counts in (`content.mint`, Sprint 54). */
  mint?: Address;
  /** A source byte written into the first UNUSED subject slot: a refusal's (`cake_counter_unused`). */
  unusedSource?: number;
  /** Accounts passed after the listed slots and BEFORE the subjects' own (Sprint 55: an R3 Cake's `LedgerRules`). */
  tail?: Address[];
};

const ZERO = address("11111111111111111111111111111111");
const argSubject = (s: Subject) => ({
  source: s.source,
  field: s.field ?? 0,
  group: s.group ?? 0,
  direction: s.direction ?? 0,
  feed_index: s.index ?? (s.feed ? FEEDS[s.feed].index : 0),
});

/** `cake_create`'s arguments (`CakeCreateArgs`, 239 bytes). */
export function cakeCreateArgs(a: CakeAsk): Uint8Array {
  const subjects = Array.from({ length: 10 }, (_, i) =>
    a.subjects[i]
      ? argSubject(a.subjects[i]!)
      : i === a.subjects.length && a.unusedSource
        ? { source: a.unusedSource }
        : {},
  );
  return encode(CAKE_CREATE_ARGS, {
    format: a.format,
    subject_count: a.subjects.length,
    answer_count: a.answerCount ?? 2,
    content: {
      deadline_at: a.deadlineAt,
      epoch_start: a.epochStart ?? 0n,
      epoch_end: a.epochEnd ?? 0n,
      currency: a.usdc ? 1 : 0,
      order_desc: a.orderDesc ?? 0,
      line: a.line ?? 0n,
      min_gap: a.minGap ?? 0n,
      mint: a.mint ?? ZERO,
      rule_hash: a.ruleHash ?? new Uint8Array(32),
    },
    subjects,
    operators: a.operators ?? [ZERO, ZERO],
  });
}

/** `cake_create` (53): the payer signs, the Cake at `["cake", campaign]`, the pools after the event slots. */
export async function cakeCreateIx(payer: TransactionSigner, campaign: Address, a: CakeAsk) {
  const cake = await P.cakePda(campaign);
  const pools = [...(a.tail ?? []).map(ro), ...a.subjects.flatMap((s) => (s.pool ? [ro(s.pool)] : []))];
  const accounts = [signer(payer, true), ro(await P.configPda()), rw(cake), ro(campaign), ro(SYSTEM_PROGRAM)];
  return ix([...accounts, ...eventSlots(), ...pools], data(53, cakeCreateArgs(a)));
}

/** The stored subject of `s`, as `subjects.rs` writes it. */
const storedSubject = (s: Subject) =>
  encode(CAKE_SUBJECT, {
    source: s.source,
    field: s.field ?? 0,
    group: s.group ?? 0,
    account: s.pool ?? ZERO,
    feed_id: s.feed ? feedBytes(FEEDS[s.feed].id) : new Uint8Array(32),
  });

/** `t` rounded down to the question grid (300 s), where a Cake's deadline must lie. */
export const onGrid = (t: bigint) => t - (((t % 300n) + 300n) % 300n);

/**
 * The kit's oracle of `content.rs`'s hash: the head, `opens_at` on the 300 s grid, the deadline, the content's rest,
 * ten subjects; a Cake on stake pools hashes zero for both the opening and the deadline (amended PROP 2).
 */
export function contentHashOf(a: CakeAsk, now: bigint): Uint8Array {
  const opensAt = now - (((now % 60n) + 60n) % 60n);
  const pool = a.subjects[0]?.source === Source.StakePoolYield || a.subjects[0]?.source === Source.StakePoolSize;
  const content = encode(CAKE_CONTENT, {
    opens_at: opensAt,
    deadline_at: a.deadlineAt,
    epoch_start: a.epochStart ?? 0n,
    epoch_end: a.epochEnd ?? 0n,
    currency: a.usdc ? 1 : 0,
    order_desc: a.orderDesc ?? 0,
    line: a.line ?? 0n,
    min_gap: a.minGap ?? 0n,
    mint: a.mint ?? ZERO,
    rule_hash: a.ruleHash ?? new Uint8Array(32),
  });
  const head = new Uint8Array(16);
  const view = new DataView(head.buffer);
  view.setBigInt64(0, pool ? 0n : onGrid(opensAt), true);
  view.setBigInt64(8, pool ? 0n : a.deadlineAt, true);
  const hash = createHash("sha256")
    .update(Uint8Array.of(a.format, a.subjects.length, a.answerCount ?? 2))
    .update(head)
    .update(content.subarray(16));
  for (let i = 0; i < 10; i++) hash.update(a.subjects[i] ? storedSubject(a.subjects[i]!) : new Uint8Array(68));
  return new Uint8Array(hash.digest());
}

/** Kind 19's question key: `sha256(19, content_hash, currency)` (section 5.3). */
export const cakeKeyOf = (a: CakeAsk, now: bigint) =>
  new Uint8Array(
    createHash("sha256")
      .update(Uint8Array.of(CAKE_KIND))
      .update(contentHashOf(a, now))
      .update(Uint8Array.of(a.usdc ? 1 : 0))
      .digest(),
  );

export const addressBytes = (a: Address) => getAddressEncoder().encode(a) as Uint8Array;
