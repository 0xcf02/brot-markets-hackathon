/**
 * Purpose: the Cake's four instructions (QUESTION-FORMATS-SPEC 1.0.3 sections 4.1, 5.1, 5.2 and 8.2), built by the
 *          Codama client from the Shank IDL: `cake_create` (53) from a two-answer question's compact content, each
 *          stake-pool subject's pool after the listed slots in subject order; `cake_record` (60) with one proof or pool
 *          per subject named, in subject order; `cake_resolve` (61) and `cake_release` (54) (./cake-resolve.ts, split out in Sprint 52).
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

import { getCakeCreateInstruction } from "../../idl/generated/instructions";
import { Currency, Direction, Format, SubjectSource } from "../../idl/generated/types";
import { configAddress } from "../../read/pdas";
import { ledgerNamesProgram } from "../../read/ledger";
import { cakeAddress, ledgerRulesAddress } from "../../read/pdas-questions";
import { CAKE_MAX_SUBJECTS } from "./cake-record";
import { withAccounts } from "./token-tail";

export * from "./cake-record";
export * from "./cake-resolve";

const ZERO = "11111111111111111111111111111111" as Address;

/** One subject as an opener names it: a price by its feed index, a stake pool by its pool. */
export type CakeSubjectAsk = {
  source: SubjectSource;
  /** Duel groups: 0 for A, 1 for B (F3); 0 for every F2 subject. */
  group?: number;
  /** A price subject's index in this cluster's compiled feed list (`feeds.rs`). */
  feedIndex?: number;
  /**
   * A stake-pool or counter subject's pool (or vault), passed after the listed slots, in subject order; a ledger subject's program on a by-program
   * rule (`field` 1 or 2), whose address is all the program reads.
   */
  pool?: Address;
  /**
   * A counter subject's field (Sprint 54): a DAMM v2 pool's counter 0 to 3, a CLMM pool's total 0 or 1, a vault's 0 to 2; a ledger subject's
   * rule slot (Sprint 55, `LEDGER_RULE`); zero otherwise.
   */
  field?: number;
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

const POOL_SOURCES: readonly SubjectSource[] = [
  SubjectSource.StakePoolYield,
  SubjectSource.StakePoolSize,
  // Sprint 54: a counter subject passes its pool or vault the same way (`counters.rs`), after the listed slots, in subject order.
  SubjectSource.DammV2Fees,
  SubjectSource.ClmmFees,
  SubjectSource.KaminoVaultFees,
];
/**
 * Whether a subject of `source` passes its account at the Cake's creation (a stake pool or a counter does; a price does not; a ledger subject
 * only when its rule names a program, `field` 1 or 2: the program's address, from which nothing is read).
 */
export const subjectPassesAccount = (source: SubjectSource, field = 0): boolean =>
  source === SubjectSource.Ledger ? ledgerNamesProgram(field) : POOL_SOURCES.includes(source);

const readonly = (address: Address) => ({ address, role: AccountRole.READONLY });

/** The ten subject arguments, every unused one zero (no field is optional, D-j). */
function subjectArgs(subjects: readonly CakeSubjectAsk[]) {
  return Array.from({ length: CAKE_MAX_SUBJECTS }, (_, i) => {
    const s = subjects[i];
    return {
      source: s?.source ?? SubjectSource.PythPrice,
      field: s?.field ?? 0,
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
    if (subjectPassesAccount(s.source, s.field) !== (s.pool !== undefined))
      throw new RangeError(
        "a stake-pool or counter subject names its pool, a ledger subject on a by-program rule its program, and no other subject names any",
      );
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
  // Sprint 55: an R3 Cake's tail is `LedgerRules` first (read-only, `["ledger_rules"]`), then each by-program subject's program in subject order.
  const rules = ask.subjects.some((s) => s.source === SubjectSource.Ledger)
    ? [readonly(await ledgerRulesAddress())]
    : [];
  return withAccounts(ix, [...rules, ...pools]);
}
