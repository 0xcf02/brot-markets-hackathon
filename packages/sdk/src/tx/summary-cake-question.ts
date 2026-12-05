/**
 * Purpose: the question a Cake's creation names, in words (QUESTION-FORMATS-SPEC 1.0.5 sections 4.1 and 6.2 to 6.3): each
 *          subject by its feed (the cluster's compiled list by index) or its pool, F2's line in its unit, the period and the
 *          order, the deadline and the currency. Shared by ./summary-cake.ts (a Cake's creation) and ./summary-pot-words.ts
 *          (`feedName`). Moved out of ./summary-cake.ts, which passed 200 lines, unchanged.
 * Version: 0.1.0
 * Sprint:  47 (lane qw: the Cake and kind 19); 49's fix round
 */
import type { Address, AccountRole } from "@solana/kit";

import { Format, SubjectSource } from "../idl/generated/types";
import type { Cluster } from "../read/clusters";
import { isCounterSource } from "../read/chain/counters";
import { feedLabel, feedsOf } from "../read/feeds";
import { ledgerNamesProgram } from "../read/ledger";
import { formatBps, formatSol, formatUtc } from "../read/format";

type Meta = { address: Address; role: AccountRole };

export const POOLS: readonly number[] = [SubjectSource.StakePoolYield, SubjectSource.StakePoolSize];
/**
 * Whether a subject of `source` passes its pool, vault or stake pool after the listed accounts (Sprint 54: a counter does too; Sprint 55: a ledger
 * subject passes the program a by-program rule names, `field` 1 or 2, and `LedgerRules` once before them all: ./summary-cake-ledger.ts).
 */
export const passesAccount = (source: number, field = 0): boolean =>
  source === SubjectSource.Ledger ? ledgerNamesProgram(field) : POOLS.includes(source) || isCounterSource(source);
export type Subject = { source: number; group: number; feedIndex: number; field?: number };
/** The subjects a creation names (`subject_count` of the ten). */
export const used = (d: Record<string, any>): Subject[] =>
  (d.subjects as Subject[]).slice(0, Math.min(d.subjectCount, 10));

/** A price subject's feed by its index in the cluster's list, or the index alone when the cluster is not known. */
export function feedName(index: number, cluster: Cluster | undefined): string {
  if (!cluster) return `feed ${index} of the cluster's compiled list`;
  const entry = feedsOf(cluster)[index];
  return entry
    ? feedLabel(entry[1])
    : `feed ${index}, past the ${cluster} list (the program refuses it, FeedNotOnList)`;
}

const SOURCE_WORDS: Partial<Record<number, string>> = {
  [SubjectSource.PythPrice]: "price",
  [SubjectSource.StakePoolYield]: "stake pool SOL per pool token",
  [SubjectSource.StakePoolSize]: "stake pool size (SOL)",
};

/** A counter subject in words (Sprint 54: `counters::last_field`): the pool's or vault's own counter, by source and field. */
const COUNTER_WORDS: Partial<Record<number, readonly string[]>> = {
  [SubjectSource.DammV2Fees]: [
    "LP fees on token A",
    "LP fees on token B",
    "protocol fees on token A",
    "protocol fees on token B",
  ],
  [SubjectSource.ClmmFees]: ["total fees on token 0", "total fees on token 1"],
  [SubjectSource.KaminoVaultFees]: ["performance fees", "management fees", "earned interest"],
};
export const counterWords = (source: number, field: number): string =>
  COUNTER_WORDS[source]?.[field] ?? `counter ${field} of source ${source}`;

export function subjectsText(d: Record<string, any>, extra: readonly Meta[], cluster: Cluster | undefined): string {
  let pool = 0;
  const one = (s: Subject) => {
    const what = isCounterSource(s.source)
      ? `${counterWords(s.source, s.field ?? 0)}, counted from the opening`
      : (SOURCE_WORDS[s.source] ?? `source ${s.source}`);
    const on = passesAccount(s.source) ? (extra[pool++]?.address ?? "a missing pool") : feedName(s.feedIndex, cluster);
    return d.format === Format.Duel ? `${what} of ${on} (side ${s.group === 0 ? "A" : "B"})` : `${what} of ${on}`;
  };
  return used(d).map(one).join(", ");
}

/** F2's line in its unit: a rate's change in % (bps), or SOL gained. */
const lineWords = (source: number, line: bigint) =>
  source === SubjectSource.StakePoolSize
    ? `a gain of ${formatSol(line)} SOL`
    : `a change of ${line < 0n ? "-" : "+"}${formatBps(line < 0n ? -line : line)} in SOL per pool token`;

/** The question a Cake's creation names, in words: its format, what it compares, its line or order, period, currency. */
export function questionText(d: Record<string, any>): string {
  const c = d.content;
  const source = used(d)[0]?.source ?? SubjectSource.PythPrice;
  const pools = POOLS.includes(source);
  const counted = isCounterSource(source);
  const period = pools ? `from epoch ${c.epochStart} to epoch ${c.epochEnd}` : "from the opening to the deadline";
  const change = counted
    ? "growth of its fee counters in the question's own token"
    : source === SubjectSource.StakePoolSize
      ? "growth in SOL"
      : pools
        ? "SOL per pool token's change in %"
        : "change in %";
  const shape =
    d.format === Format.OverUnder
      ? `Above or Below ${lineWords(source, c.line)}, ${period} (Above at or over it)`
      : d.format === Format.Duel
        ? `side A's ${change} against side B's, ${period} (${c.orderDesc ? "the smaller" : "the greater"} wins for side A; a tie is side B's)`
        : `format ${Format[d.format] ?? d.format}`;
  return `${shape}, deadline ${formatUtc(c.deadlineAt)}, in ${c.currency === 1 ? "USDC" : "SOL"}`;
}
