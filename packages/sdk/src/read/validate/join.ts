/**
 * Purpose: `checkJoin`, the SDK's mirror of `user_join_campaign`'s rules for the preview: from the
 *          campaign, the config, the baker's entry, the metric account and the chain's clock, the first
 *          refusal the program would return, or the return estimate the join will be checked against.
 *          Mirrors programs/brot-markets/src/instructions/entries/join_campaign.rs and join_lock.rs.
 * Version: 0.2.7 (Sprint 57: rule 3's role keys; 0.2.6, Sprint 55's fix round: the ledger poster's bar at an R3 campaign, `posterCannotJoin`; 0.2.5, Sprint 54's fix round: the operators' step moved to ./demo-join.ts, shared with the sealed entry; 0.2.4, a house demonstration's operators for kinds 9 to 18, ../demo-operators.ts; 0.2.3, Sprint 47: kind 19's lock and a house demonstration's operators, `OperatorCannotJoin`; 0.2.2, Sprint
 *          46: kinds 9 and 10's lock, the schedule for kind 9's epoch target; 0.2.1, Sprint 28's review: a Turbo asked for
 *          at a surcharge of 0 is refused; 0.2.0, Sprint 28: the Turbo, `turbo_of` in join_rules.rs; 0.1.1, Sprint 26:
 *          the estimate counts the added prizes' pot parts in R, as join_core.rs does)
 * Sprint:  05 (SDK); 26; 28; 46; 47; 54; 57
 *
 * Order, as the handler runs it after its slot checks: the metric account is the campaign's; `Open`;
 * before the entry close; the join lock (the reader's errors, `OutcomeKnowable`, then the price buffer); on kind 19,
 * a house demonstration's operators (`OperatorCannotJoin`, join_core.rs's gated call, which needs `baker`; kinds 9 to 19); on an R3 campaign, the ledger poster (`OperatorCannotJoin`, `join_poster.rs`); rule 3's role keys (Sprint 57, ./role-keys.ts, needs `baker`); the pause; the campaign's minimum entry; the Turbo the client signs for (the TURBO switch, `TurboTooSmall`,
 * `TurboAboveMaxLamports`); the entry total the client signs; the estimate, which leaves the Turbo out.
 */
import { BrotRefusal, isRefusal, refuse } from "../errors";
import { OperatingLevel, ReaderKind, Side, Status } from "../constants";
import type { Campaign, Entry, GlobalConfig } from "../accounts";
import { entryTotal } from "../accounts";
import { joinBufferRefuses, joinPriceReading, outcomeKnowable } from "../knowable";
import { estimateReturnBps } from "../math/payout";
import { maxBig } from "../math/integers";
import { turboOf, turboSurcharge } from "../math/turbo";
import { demoOperators, posterCannotJoin } from "./demo-join";
import { roleKeysCannotJoin } from "./role-keys";
import type { EpochSchedule } from "../chain/epoch";
import type { FetchedAccount } from "../quote";
import type { ChainTime } from "../rpc";

export type JoinCheckInput = {
  campaign: Campaign;
  config: GlobalConfig;
  /** The baker's `Entry`, or `null` before the first join. */
  entry: Entry | null;
  metric: FetchedAccount;
  chain: ChainTime;
  side: Side;
  amount: bigint;
  /** What the client will sign; omit to learn the estimate first. */
  minReturnBps?: number;
  expectedEntryTotal?: bigint;
  /** The most Turbo surcharge the client signs for (Sprint 28); 0 or left out: no Turbo. */
  maxTurboLamports?: bigint;
  /**
   * The Turbo asked for at its exact surcharge (Sprint 28's review): the bound is the surcharge at the campaign's
   * rate, and a surcharge of 0 is refused (`TurboTooSmall`), never signed as a bound of 0. Overrides
   * `maxTurboLamports`.
   */
  turbo?: boolean;
  /**
   * Sprint 46, kind 9 on an epoch: the EpochSchedule sysvar the program's lock reads; left out, it is read from the
   * metric account, which for such a campaign is that sysvar.
   */
  epochSchedule?: EpochSchedule;
  /**
   * Sprint 47: the joining wallet, which kind 19's house demonstration refuses when it is an operator (section 7.9).
   * Left out, that one check is not made, and a demonstration's preview says so (`operatorUnchecked`).
   */
  baker?: string;
  /**
   * Sprint 55's fix round: an R3 campaign's join reads `LedgerRules` (the account at `["ledger_rules"]`, or `null` when it does not exist) and
   * bars the key it names as the poster (`OperatorCannotJoin`). Left out on an R3 campaign, that one check is not made (`posterUnchecked`).
   */
  ledgerRules?: FetchedAccount | null;
};

export type JoinCheck =
  | {
      ok: true;
      estimateBps: bigint;
      isFirst: boolean;
      expectedEntryTotal: bigint;
      joinIndex: number;
      /** The Turbo surcharge the join pays on top of the amount, at the campaign's rate (0: none). */
      turbo: bigint;
      /** Sprint 47: a kind 19 house demonstration previewed with no `baker`, so its operator check was not made. */
      operatorUnchecked?: boolean;
      /** Sprint 55: an R3 campaign previewed with no `baker` or no `ledgerRules`, so the poster's bar was not checked. */
      posterUnchecked?: boolean;
    }
  | { ok: false; refusal: BrotRefusal };

function check(input: JoinCheckInput): Extract<JoinCheck, { ok: true }> {
  const { campaign, chain } = input;
  if (input.metric.address !== campaign.metricAccount) refuse("MetricAccountMismatch");
  if (campaign.status !== Status.Open) refuse("CampaignNotOpen");
  if (chain.unixTimestamp >= campaign.entriesCloseAt) refuse("EntriesClosed");
  if (outcomeKnowable(campaign, input.metric, chain, input.epochSchedule)) refuse("OutcomeKnowable");
  if (campaign.kind === ReaderKind.PriceTouch) {
    if (joinBufferRefuses(campaign, joinPriceReading(campaign, input.metric, chain))) refuse("JoinBufferRefused");
  }
  const unchecked = demoOperators(input);
  const posterUnchecked = posterCannotJoin(input);
  // Sprint 57, rule 3: a role key never joins (6403 to 6408), after the operators' rules and before the pause. Left out, `baker` makes no check.
  if (input.baker !== undefined) roleKeysCannotJoin(input.config, input.baker);
  if (input.config.operatingLevel !== OperatingLevel.Normal) refuse("JoinWhilePaused");
  if (input.amount < campaign.minEntryLamports) refuse("BelowCampaignMinEntry");
  const features = input.config.switches.featuresEnabled;
  const rate = campaign.turboSurchargeBps;
  // An asked-for Turbo whose surcharge would be 0 is refused as the program refuses it, the switch first.
  const asked = input.turbo ? maxBig(turboSurcharge(input.amount, rate), 1n) : undefined;
  const turbo = turboOf(asked ?? input.maxTurboLamports ?? 0n, input.amount, rate, features);
  const total = entryTotal(input.entry);
  if ((input.expectedEntryTotal ?? total) !== total) refuse("EntryTotalMismatch");
  const isFirst = (input.entry?.isFirst ?? false) || campaign.poolYes + campaign.poolNo === 0n;
  const [side, other] =
    input.side === Side.Yes ? [campaign.poolYes, campaign.poolNo] : [campaign.poolNo, campaign.poolYes];
  const estimateBps = estimateReturnBps({
    amount: input.amount,
    sideAfter: side + input.amount,
    other,
    prize: campaign.prizeLamports + campaign.sponsorPrizeLamports,
    feeBps: campaign.feeBps,
    oneSidedFeeBps: campaign.oneSidedFeeBps,
    creatorShareBps: campaign.creatorShareBps,
    isFirst,
  });
  if (estimateBps < BigInt(input.minReturnBps ?? 0)) refuse("ReturnBelowMinimum");
  const joinIndex = input.entry?.joinCount ?? 0;
  const done = { ok: true as const, estimateBps, isFirst, expectedEntryTotal: total, joinIndex, turbo };
  return {
    ...done,
    ...(unchecked ? { operatorUnchecked: true } : {}),
    ...(posterUnchecked ? { posterUnchecked: true } : {}),
  };
}

/** The preview's verdict on a join: the estimate it will be checked against, or the program's refusal. */
export function checkJoin(input: JoinCheckInput): JoinCheck {
  try {
    return check(input);
  } catch (error) {
    if (isRefusal(error)) return { ok: false, refusal: error };
    throw error;
  }
}
