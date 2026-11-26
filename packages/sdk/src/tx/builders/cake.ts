/**
 * Purpose: the Cake's four instructions (QUESTION-FORMATS-SPEC 1.0.3 sections 4.1, 5.1, 5.2 and 8.2), built by the
 *          Codama client from the Shank IDL: `cake_create` (53) from a two-answer question's compact content, each
 *          stake-pool subject's pool after the listed slots in subject order; `cake_record` (60) with one proof or pool
 *          per subject named, in subject order; `cake_resolve` (61); `cake_release` (54), the rent to the Cake's payer.
 *          `cake_record` and `cake_resolve` also serve a pot's Cake (`pot: true`), which lies at `["pot_cake", pot]`.
 *          The devnet build's instructions only (read/clusters.ts).
 * Version: 0.1.0
 * Sprint:  47 (lane qw: the Cake and kind 19)
 *
 * A builder checks nothing a program rule decides (A-10): the shape of what it is given (ten subjects at most, a proof
 * per subject named), and the Cake's address, `["cake", campaign]`, derived here. A price subject names its feed by its
 * index in the cluster's compiled list and passes no account (section 8.2); a stake pool passes its pool. `cake_create`
 * and the kind 19 opening go in one transaction, signed by the same wallet (section 4.1: a fresh Cake).
 */
import { AccountRole, type Address, type Instruction, type TransactionSigner } from "@solana/kit";

import {
  getCakeCreateInstruction,
  getCakeRecordInstruction,
  getCakeReleaseInstruction,
  getCakeResolveInstruction,
} from "../../idl/generated/instructions";
import { Currency, Direction, Format, SubjectSource } from "../../idl/generated/types";
import { configAddress } from "../../read/pdas";
import { cakeAddress, potCakeAddress } from "../../read/pdas-questions";
import { withAccounts } from "./token-tail";

const ZERO = "11111111111111111111111111111111" as Address;
/** A Cake's subjects and the bits a record names (section 4.1: at most 10; the mask is a u16). */
export const CAKE_MAX_SUBJECTS = 10;

/** One subject as an opener names it: a price by its feed index, a stake pool by its pool. */
export type CakeSubjectAsk = {
  source: SubjectSource;
  /** Duel groups: 0 for A, 1 for B (F3); 0 for every F2 subject. */
  group?: number;
  /** A price subject's index in this cluster's compiled feed list (`feeds.rs`). */
  feedIndex?: number;
  /** A stake-pool subject's pool, passed after the listed slots. */
  pool?: Address;
};

/** A two-answer question's compact content (`CompactContent`, section 8.2); the program adds `opens_at`. */
export type CakeAsk = {
  format: Format;
  subjects: readonly CakeSubjectAsk[];
  deadlineAt: bigint;
  /** A stake-pool question's E0 and E1 (section 6.3); zero otherwise. */
  epochStart?: bigint;
  epochEnd?: bigint;
  currency?: Currency;
  /** F3: the group 0's change must be the lower one. */
  orderDesc?: boolean;
  /** F2's line: YES at or above it. */
  line?: bigint;
  minGap?: bigint;
  mint?: Address;
  ruleHash?: Uint8Array;
  /** Two for kind 19. */
  answerCount?: number;
};

const POOL_SOURCES: readonly SubjectSource[] = [SubjectSource.StakePoolYield, SubjectSource.StakePoolSize];
/** Whether a subject of `source` passes its account at the Cake's creation (a stake pool does; a price does not). */
export const subjectPassesAccount = (source: SubjectSource): boolean => POOL_SOURCES.includes(source);

const readonly = (address: Address) => ({ address, role: AccountRole.READONLY });

/** The ten subject arguments, every unused one zero (no field is optional, D-j). */
function subjectArgs(subjects: readonly CakeSubjectAsk[]) {
  return Array.from({ length: CAKE_MAX_SUBJECTS }, (_, i) => {
    const s = subjects[i];
    return {
      source: s?.source ?? SubjectSource.PythPrice,
      field: 0,
      group: s?.group ?? 0,
      direction: Direction.Above,
      feedIndex: s?.feedIndex ?? 0,
    };
  });
}

/** `cake_create`: the payer signs and pays the Cake's rent; the Cake at `["cake", campaign]`; the pools after it. */
export async function buildCakeCreate(a: {
  payer: TransactionSigner;
  /** The kind 19 campaign the same transaction opens next: its address only. */
  campaign: Address;
  ask: CakeAsk;
  /** A house demonstration's two operator keys (section 7.9); none for any other Cake. */
  operators?: readonly Address[];
}): Promise<Instruction> {
  const { ask } = a;
  if (ask.subjects.length < 1 || ask.subjects.length > CAKE_MAX_SUBJECTS)
    throw new RangeError(`a Cake reads 1 to ${CAKE_MAX_SUBJECTS} subjects`);
  if ((a.operators?.length ?? 0) > 2) throw new RangeError("a house demonstration names at most two operators");
  for (const s of ask.subjects) {
    if (subjectPassesAccount(s.source) !== (s.pool !== undefined))
      throw new RangeError("a stake-pool subject names its pool, and only a stake-pool subject does");
  }
  const operators = [...(a.operators ?? []), ZERO, ZERO].slice(0, 2);
  const ix = getCakeCreateInstruction({
    payer: a.payer,
    config: await configAddress(),
    cake: await cakeAddress(a.campaign),
    campaign: a.campaign,
    format: ask.format,
    subjectCount: ask.subjects.length,
    answerCount: ask.answerCount ?? 2,
    content: {
      deadlineAt: ask.deadlineAt,
      epochStart: ask.epochStart ?? 0n,
      epochEnd: ask.epochEnd ?? 0n,
      currency: ask.currency ?? Currency.Sol,
      orderDesc: ask.orderDesc ?? false,
      line: ask.line ?? 0n,
      minGap: ask.minGap ?? 0n,
      mint: ask.mint ?? ZERO,
      ruleHash: ask.ruleHash ?? new Uint8Array(32),
    },
    subjects: subjectArgs(ask.subjects),
    operators,
  });
  const pools = ask.subjects.flatMap((s) => (s.pool ? [readonly(s.pool)] : []));
  return withAccounts(ix, pools);
}

/**
 * What `cake_record` records: a subject's baseline (0), its measure (1), a DBC curve's stamp (2: the subject's own
 * `VirtualPool`, its `finish_curve_timestamp` recorded as its measure), a race's touch (3: K8's proof of a price at a whole
 * minute, `at`, whose price is at or past the subject's target) or the Clock's crossing (4: the cluster's own clock, no account).
 */
export type CakeRecordWhat = "baseline" | "measure" | "stamp" | "touch" | "crossing";

/** The `what` byte of each word, as the program reads it. */
export const CAKE_RECORD_WHAT: Record<CakeRecordWhat, number> = {
  baseline: 0,
  measure: 1,
  stamp: 2,
  touch: 3,
  crossing: 4,
};

/** The u16 mask of the subjects named, bit `i` for subject `i`. */
export function subjectMask(subjects: readonly number[]): number {
  let mask = 0;
  for (const i of subjects) {
    if (!Number.isInteger(i) || i < 0 || i >= CAKE_MAX_SUBJECTS) throw new RangeError("a subject is 0 to 9");
    mask |= 1 << i;
  }
  return mask;
}

/**
 * `cake_record`: top level only (`CakeNotTopLevel`); the campaign's Cake, the campaign (writable, not written), and one
 * account per subject named, in subject order: K8's proof of a price at its moment, or the stake pool in its epoch.
 */
export async function buildCakeRecord(a: {
  /** The kind 19 campaign that holds the Cake, or the pot (with `pot: true`). */
  owner: Address;
  /** The owner is a pot: its Cake lies at `["pot_cake", pot]`, a campaign's at `["cake", campaign]`. */
  pot?: boolean;
  what: CakeRecordWhat;
  /** The subjects recorded, each once, in ascending order; a touch and a crossing name exactly one. */
  subjects: readonly number[];
  /** One proof or pool per subject, in the same order; a touch's one price account; a crossing's none. */
  accounts: readonly Address[];
  /** A touch's minute T (Unix seconds, a whole minute); zero for everything else. */
  at?: bigint;
}): Promise<Instruction> {
  const sorted = [...a.subjects].sort((x, y) => x - y);
  if (sorted.length === 0 || sorted.some((s, i) => s !== a.subjects[i] || s === sorted[i - 1]))
    throw new RangeError("name each subject once, in ascending order");
  const at = a.at ?? 0n;
  if (a.what === "touch") {
    if (a.subjects.length !== 1) throw new RangeError("a touch names exactly one subject");
    if (at <= 0n || at % 60n !== 0n)
      throw new RangeError("a touch's minute is a positive whole minute (a multiple of 60)");
  } else if (at !== 0n) throw new RangeError("only a touch names a minute");
  if (a.what === "crossing") {
    if (a.subjects.length !== 1) throw new RangeError("a Clock crossing names exactly one subject");
    if (a.accounts.length !== 0)
      throw new RangeError("a Clock crossing takes no account: the cluster's own clock is read");
  } else if (a.accounts.length !== a.subjects.length) throw new RangeError("one proof or pool per subject named");
  const ix = getCakeRecordInstruction({
    cake: await (a.pot ? potCakeAddress : cakeAddress)(a.owner),
    owner: a.owner,
    what: CAKE_RECORD_WHAT[a.what],
    subjects: subjectMask(a.subjects),
    at,
  });
  return withAccounts(ix, a.accounts.map(readonly));
}

/** `cake_resolve`: top level only; a two-answer Cake claims no radius. */
export async function buildCakeResolve(a: { owner: Address; pot?: boolean }): Promise<Instruction> {
  const cake = await (a.pot ? potCakeAddress : cakeAddress)(a.owner);
  return getCakeResolveInstruction({ cake, owner: a.owner, radius: 0n });
}

/** `cake_release`: a Cake its campaign no longer holds, or never attached once its slot passed; the rent to `payer`. */
export async function buildCakeRelease(a: { owner: Address; payer: Address }): Promise<Instruction> {
  return getCakeReleaseInstruction({ cake: await cakeAddress(a.owner), owner: a.owner, payer: a.payer });
}
