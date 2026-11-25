/**
 * Purpose: `cake_create`'s rules (instruction 53; QUESTION-FORMATS-SPEC 1.0.3 sections 3.4, 4.1, 6.0, 6.2, 6.3 and 8.2) as
 *          the program applies them, in its order, for the preview of a kind 19 opening, whose transaction creates the
 *          Cake first (so these refusals come before any of the opening's): the formats section set, not paused, the
 *          format open; the shape (`shape.rs`: counts, comparable sources, no price basket, not degenerate, each group's
 *          limits, a basket of sizes at most 7); the content's fields (`fields.rs`: what the format reads, the deadline on
 *          the 300 s grid, F2's line neither certain at birth nor past a yield's bound); the Cake's two minimums
 *          (`windows`); each subject at birth (`subjects.rs`: a price's feed on the list and, on devnet, recordable, its
 *          market open at the opening and the deadline; a pool's owner and layout, updated in this or the last epoch;
 *          E0 the next epoch, E1 at least two later and the last that starts before the deadline at the epoch's pace);
 *          and the canonical order (`check_order`). Returns the content and subjects the Cake would store.
 * Version: 0.1.1 (the fix round: the constants named and pinned, a missing pool and a feed past the list refused)
 * Sprint:  47 (lane qw; the program lane's fix round, ORCH 2026-11-24)
 */
import { getAddressEncoder } from "@solana/kit";

import { Format, OperatingLevel, SubjectSource } from "../../idl/generated/types";
import type { GlobalConfig, RawAccount } from "../accounts";
import { expandedContent, storedSubjects, type CakeQuestion, type StoredSubject } from "../cake-key";
import { clusterSchedule } from "../chain/clock";
import { readStakePool } from "../chain/accounts";
import { firstSlotOfEpoch, type EpochSchedule } from "../chain/epoch";
import type { Cluster } from "../clusters";
import { refuse } from "../errors";
import { feedHoursOf, insideWindow, windowOf } from "../feed-hours";
import { feedsOf } from "../feeds";
import { storedFormats } from "../formats";
import { bytesToHex } from "../bytes";
import { entriesCloseAt } from "../math/schedule";
import type { ChainTime } from "../rpc";

/** `feeds/index.rs` `RECORDABLE`: the devnet feeds Brot records (the others' prices are not posted there). */
export const RECORDABLE_FEEDS_DEVNET: readonly number[] = [0, 1, 2, 3, 4, 5, 9, 12, 17];
const U64_MAX = (1n << 64n) - 1n;
/** The program's constants these rules read, each held to its Rust source by contract-cake-constants (red team M7). */
export const CAKE_LIMITS = {
  groupMax: 5,
  poolSizeMax: 7,
  lineBpsFloor: -10_000n,
  lineBpsCeil: 1_000_000n,
  firstSlotPaceMs: 400n,
  clockMinSlotMs: 200n,
  clockMaxSlotMs: 1_000n,
  questionGridSecs: 300n,
} as const;
const L = CAKE_LIMITS;
const S = SubjectSource;
const POOLS: readonly SubjectSource[] = [S.StakePoolYield, S.StakePoolSize];
const addressBytes = (a: string) => Uint8Array.from(getAddressEncoder().encode(a as never));

/** `group_limits`: each group's most subjects by format and source; `CakeContentInvalid` for any other pair. */
export function cakeGroupLimits(format: Format, source: SubjectSource): [number, number] {
  if (format === Format.Duel && (source === S.PythPrice || source === S.StakePoolYield)) return [1, 1];
  if (format === Format.Duel && source === S.StakePoolSize) return [L.groupMax, L.groupMax];
  if (format === Format.OverUnder && source === S.StakePoolYield) return [1, 0];
  if (format === Format.OverUnder && source === S.StakePoolSize) return [10, 0];
  return refuse("CakeContentInvalid");
}

/** `check_shape`. */
function checkShape(q: CakeQuestion, maxSubjects: number): SubjectSource {
  const count = q.subjects.length;
  if ((q.answerCount ?? 2) !== 2 || count === 0 || count > Math.min(maxSubjects, 10)) refuse("CakeContentInvalid");
  const source = q.subjects[0]!.source;
  if (q.subjects.some((s) => s.source !== source)) refuse("SubjectsNotComparable");
  const a = q.subjects.filter((s) => (s.group ?? 0) === 0).length;
  const b = q.subjects.filter((s) => (s.group ?? 0) === 1).length;
  if (source === S.PythPrice && (a > 1 || b > 1)) refuse("PriceBasketRefused");
  const asked = [S.PythPrice, S.Clock, S.VoteStake, S.DbcGraduation].includes(source);
  if (q.format === Format.OverUnder && count === 1 && asked) refuse("DegenerateQuestion");
  const [maxA, maxB] = cakeGroupLimits(q.format, source);
  if (source === S.StakePoolSize && count > L.poolSizeMax) refuse("CakeContentInvalid");
  const groupsOk = a >= 1 && a <= maxA && b <= maxB && (maxB === 0 || b >= 1) && a + b === count;
  const fieldsOk = q.subjects.every((s) => source === S.PythPrice || (s.feedIndex ?? 0) === 0);
  if (!groupsOk || !fieldsOk) refuse("CakeContentInvalid");
  return source;
}

/** `check_fields`: the content's fields against the format and source, the deadline's grid, F2's line. */
function checkFields(q: CakeQuestion, source: SubjectSource) {
  const duel = q.format === Format.Duel;
  const pool = POOLS.includes(source);
  const zero = (b?: Uint8Array) => b === undefined || b.every((x) => x === 0);
  const epochsOk = pool || ((q.epochStart ?? 0n) === 0n && (q.epochEnd ?? 0n) === 0n);
  const mintZero = q.mint === undefined || q.mint === "11111111111111111111111111111111";
  const line = q.line ?? 0n;
  const ok = (duel || !q.orderDesc) && (!duel || line === 0n) && (q.minGap ?? 0n) === 0n && mintZero;
  if (!ok || !zero(q.ruleHash) || !epochsOk) refuse("CakeContentInvalid");
  const grid = L.questionGridSecs;
  if (((q.deadlineAt % grid) + grid) % grid !== 0n) refuse("CakeContentInvalid");
  if (duel) return;
  const most = U64_MAX * BigInt(q.subjects.length);
  const certain = source === S.StakePoolYield ? line <= L.lineBpsFloor : line <= -most || line > most;
  if (certain) refuse("AnswerCertainAtBirth");
  if (source === S.StakePoolYield && line > L.lineBpsCeil) refuse("CakeContentInvalid");
}

/** `market_open`: a feed outside the around-the-clock class is open at both moments, inside its window. */
export function marketOpen(cluster: Cluster, feedHex: string, opensAt: bigint, deadlineAt: bigint) {
  const hours = feedHoursOf(cluster, feedHex);
  if (hours === null) refuse("OutsideMarketWindow");
  if (hours === "AroundTheClock") return;
  const window = windowOf(hours) ?? refuse("OutsideMarketWindow");
  if (!insideWindow(window, opensAt) || !insideWindow(window, deadlineAt)) refuse("MarketClosedAtBirth");
}

/** What the pace check of `epochs_at_birth` reads: the Clock sysvar's epoch start and the EpochSchedule sysvar. */
export type EpochPace = { epochStartTimestamp: bigint; epochSchedule: EpochSchedule };

/** `projected_start`: when `epoch` starts at the current epoch's measured pace (200 to 1,000 ms; 400 at its start). */
export function projectedStart(epoch: bigint, chain: ChainTime, pace: EpochPace): bigint {
  const schedule = clusterSchedule(pace.epochSchedule, chain);
  const currentFirst = firstSlotOfEpoch(schedule, chain.epoch);
  const elapsedSlots = chain.slot > currentFirst ? chain.slot - currentFirst : 0n;
  const elapsed = chain.unixTimestamp - pace.epochStartTimestamp;
  const elapsedMs = (elapsed > 0n ? elapsed : 0n) * 1_000n;
  const raw = elapsedSlots === 0n ? L.firstSlotPaceMs : elapsedMs / elapsedSlots;
  const clamped = raw < L.clockMinSlotMs ? L.clockMinSlotMs : raw > L.clockMaxSlotMs ? L.clockMaxSlotMs : raw;
  const ms = elapsedSlots === 0n ? raw : clamped;
  const ahead = firstSlotOfEpoch(schedule, epoch) - currentFirst;
  if (ahead < 0n) refuse("WindowOutOfRange");
  return pace.epochStartTimestamp + (ahead * ms) / 1_000n;
}

/** `epochs_at_birth`: E0 the next epoch, E1 at least E0 + 2, E1 the last epoch that starts before the deadline. */
function epochsAtBirth(q: CakeQuestion, chain: ChainTime, pace: EpochPace) {
  const [e0, e1] = [q.epochStart ?? 0n, q.epochEnd ?? 0n];
  if (chain.epoch + 1n !== e0) refuse("WindowOutOfRange");
  if (e1 < e0 + 2n) refuse("TooFewEpochTurns");
  const before = projectedStart(e1, chain, pace) < q.deadlineAt;
  const last = projectedStart(e1 + 1n, chain, pace) >= q.deadlineAt;
  if (!before || !last) refuse("WindowOutOfRange");
}

/** `check_order`: ascending by group then key (a feed id or an account), group 0 led by the lower key, all distinct. */
export function checkOrder(subjects: readonly StoredSubject[], keyOf: (s: StoredSubject) => string) {
  const k = subjects.map(keyOf);
  const ordered = subjects.every(
    (s, i) => i === 0 || subjects[i - 1]!.group < s.group || (subjects[i - 1]!.group === s.group && k[i - 1]! < k[i]!),
  );
  const first = (g: number) => k[subjects.findIndex((s) => s.group === g)];
  const [a, b] = [first(0), first(1)];
  const led = a === undefined || b === undefined || a < b;
  if (!ordered || !led || new Set(k).size !== k.length) refuse("CakeContentInvalid");
}

export type CakeCreateCheckInput = {
  question: CakeQuestion;
  config: GlobalConfig;
  chain: ChainTime;
  cluster: Cluster;
  /** Each stake-pool subject's pool account, in subject order (`null` where none was read). */
  pools: readonly (RawAccount | null)[];
  /** A stake-pool question's pace (the Clock sysvar's epoch start, the EpochSchedule sysvar). */
  pace?: EpochPace;
};

/** `cake_create`'s checks, in its order; the content and subjects the Cake would store, or the program's refusal. */
export function checkCakeCreate(input: CakeCreateCheckInput) {
  const { question: q, config, chain, cluster } = input;
  const formats = storedFormats(config) ?? refuse("FormatsSectionUnset");
  if (config.operatingLevel === OperatingLevel.EntriesHalted) refuse("OpenWhilePaused");
  if (q.format >= 32 || ((formats.formatsEnabled >>> q.format) & 1) === 0) refuse("FormatNotOpen");
  const source = checkShape(q, formats.maxSubjects);
  const content = expandedContent(q, chain.unixTimestamp);
  checkFields(q, source);
  // `Currency::from_arg` (red team L4): 0 SOL or 1 USDC.
  if (q.currency !== undefined && q.currency !== 0 && q.currency !== 1) refuse("CurrencyUnknown");
  const opens = BigInt(content.opensAt);
  const close = entriesCloseAt(opens, q.deadlineAt, config.schedule);
  const windowOk = q.deadlineAt - opens >= BigInt(formats.cakeMinWindowSecs);
  if (!windowOk || close - opens < BigInt(formats.cakeMinEntrySecs)) refuse("WindowOutOfRange");
  // Red team L7: a feed past the list is the program's refusal, before the stored subjects are written.
  for (const s of q.subjects.filter((s) => s.source === S.PythPrice)) {
    const index = s.feedIndex ?? 0;
    if (index >= feedsOf(cluster).length) refuse("FeedNotOnList");
    if (cluster === "devnet" && !RECORDABLE_FEEDS_DEVNET.includes(index)) refuse("FeedNotOnList");
  }
  const subjects = storedSubjects(q, cluster);
  let pool = 0;
  for (const [i, s] of q.subjects.entries()) {
    if (s.source === S.PythPrice) {
      marketOpen(cluster, bytesToHex(subjects[i]!.feedId), opens, q.deadlineAt);
    } else {
      const account = input.pools[pool++];
      // A pool not read, or missing, is refused as the program refuses an account it cannot own (red team L4).
      const read = readStakePool((account?.owner as string) ?? "", account?.data ?? new Uint8Array());
      if (read.lastUpdateEpoch + 1n < chain.epoch) refuse("StakePoolNotUpdated");
    }
  }
  if (POOLS.includes(source)) epochsAtBirth(q, chain, input.pace ?? refuse("ClockScheduleUnknown"));
  const keyOf = (s: StoredSubject) =>
    s.source === S.PythPrice ? bytesToHex(s.feedId) : bytesToHex(addressBytes(s.account));
  checkOrder(subjects, keyOf);
  return { content, subjects, source };
}
