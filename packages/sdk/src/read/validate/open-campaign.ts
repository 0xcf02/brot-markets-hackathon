/**
 * Purpose: `validateOpenCampaign`, the SDK's mirror of `user_open_campaign`'s rules (TP 3.4.10, V5-PROGRAM-SPEC
 *          sections 5.1, 5.4, 5.9, 5.11 and 5.12) for the preview: from the arguments, the config, the chain's clock
 *          and the accounts the opening reads, the first refusal the program would return, in its order, with its
 *          error and row; or what the opening will store and charge. The program decides (A-10).
 * Version: 0.3.1 (2026-10-26: the admin refused, `AdminOpensNoCampaign`, and no limit on open campaigns; 0.3.0,
 *          Sprint 25: a team key refused, `TeamKeyOpensHouse`, and `Tier.None` with it; 0.2.0, Sprint 24: the
 *          tier and its exact price, the kind switched at run time, the schedule section, the minimum entry in US$ and
 *          the question marker)
 * Sprint:  05 (SDK); 24; 25
 *
 * Order, as programs/brot-markets/src/instructions/campaigns/open_campaign.rs runs it: the argument sizes (row 9);
 * row 1's byte; the canonical arguments and the feed list; the tier byte; the config: no team key (a team key opens
 * only house campaigns), not the admin, row 8's pause, the kind's switch; a paid tier the table offers; the terms
 * the creator saw; row 5 from the schedule,
 * entries closing after now; rows 2 to 4 in the kind's reader; row 7, the SOL/USD price, the payment and the minimum
 * entry; row 10, the new campaign and vault; the question marker. tests/sdk/validate-open-*.test.ts feed the program's
 * own refused cases to both, the slot and data-format ones aside (the SDK's builders cannot produce them).
 */
import { BrotRefusal, isRefusal, refuse } from "../errors";
import {
  Currency,
  DBC_MIN_GRADUATION_LAMPORTS,
  OperatingLevel,
  PROGRAM_ID,
  ReaderKind,
  SOL_USD_ACCOUNT,
  SYSTEM_PROGRAM_ID,
  Tier,
} from "../constants";
import { isTeamKey, tierTerms, type GlobalConfig } from "../accounts";
import { questionAddress, sponsoredPriceAddress } from "../pdas";
import { MAINNET_EPOCH_SCHEDULE, type EpochSchedule } from "../chain/epoch";
import { questionKey } from "../math/question";
import { checkDuration, entriesCloseAt, reviewWindowSecs } from "../math/schedule";
import {
  chargeAt,
  minEntryLamports,
  readSolUsdPrice,
  type ChainClock,
  type FetchedAccount,
  type Payment,
} from "../quote";
import {
  canonicalArguments,
  checkArgumentSizes,
  openingKind,
  openingTier,
  requireKindEnabled,
  requireTierOffered,
  type OpenArgs,
} from "./open-rules";
import { validateKind } from "./kinds";
import { rowOf } from "./rows";
import type { FeedCluster } from "../feeds";

export type { OpenArgs } from "./open-rules";

/** An account by its owner and data length, or `null` when it does not exist. */
export type AccountShape = { owner: string; dataLength: number } | null;

export type OpenCampaignCheckInput = {
  /** The signing wallet: a team key is refused (`TeamKeyOpensHouse`); it opens only house campaigns (Sprint 25). */
  signer: string;
  args: OpenArgs;
  /** The decoded `GlobalConfig`, or `null` if it does not exist. */
  config: GlobalConfig | null;
  /** The chain's clock (Clock sysvar), never the device's (A-7). */
  clock: ChainClock & { epoch: bigint };
  /** The account placed in the metric slot, as fetched (`null`: it does not exist). */
  metricAddress: string;
  metric: FetchedAccount | null;
  /** The sponsored SOL/USD account as fetched (`null`: it does not exist). Read at every opening. */
  solUsd: FetchedAccount | null;
  /** The campaign PDA and its vault as they stand now (row 10). */
  campaignAccount: AccountShape;
  vaultAccount: AccountShape;
  /** The question marker's PDA as it stands now (section 5.9): an existing marker is a duplicate question. */
  questionAccount: AccountShape;
  /** The build of the target cluster: its feed list and its floor on a curve's threshold (85 SOL; 1 SOL in a drill). */
  build?: { feeds?: FeedCluster; dbcMinGraduationLamports?: bigint };
  epochSchedule?: EpochSchedule;
  /** `StakeAtLeast` only: the vote account's stake in the current epoch. */
  voteStake?: bigint | null;
  /** `DbcGraduated` only: the account placed after the ten slots (the pool's config), as fetched (`null`: absent). */
  curveConfigAddress?: string;
  curveConfig?: FetchedAccount | null;
};

/** What the opening will store and charge, or the first refusal with its row of TP 3.4.10. */
export type OpenCampaignCheck =
  | {
      ok: true;
      tier: Tier;
      entriesCloseAt: bigint;
      reviewWindowSecs: number;
      minEntryLamports: bigint;
      priceExponent: number;
      payment: Payment;
      /** The question's key and its marker's address (section 5.9). */
      questionKey: Uint8Array;
      question: string;
    }
  | { ok: false; refusal: BrotRefusal; row: number | null };

const absent = (address: string): FetchedAccount => ({ address, owner: SYSTEM_PROGRAM_ID, data: new Uint8Array() });

/** Row 10 for one new account (`checks::create_pda_account`). */
function requireCreatable(account: AccountShape): void {
  if (account === null) return;
  if (account.owner === PROGRAM_ID) refuse("AlreadyInitialized");
  if (account.owner !== SYSTEM_PROGRAM_ID) refuse("WrongOwner");
  if (account.dataLength !== 0) refuse("AlreadyInitialized");
}

/** Section 5.9 (`question::create_marker`): a marker the program owns is a duplicate, then row 10's rules. */
function requireNewQuestion(account: AccountShape): void {
  if (account !== null && account.owner === PROGRAM_ID) refuse("DuplicateQuestion");
  requireCreatable(account);
}

async function check(input: OpenCampaignCheckInput): Promise<Extract<OpenCampaignCheck, { ok: true }>> {
  const { args, config, clock } = input;
  const build = input.build ?? {};
  checkArgumentSizes(args);
  const kind = openingKind(args.kind);
  const direction = canonicalArguments(kind, args, build.feeds ?? "devnet");
  const tier = openingTier(args.tier);
  if (config === null) return refuse("WrongOwner");
  // A team key opens only house campaigns (Sprint 25, P-3): `house_open_campaign`, never this opening.
  if (isTeamKey(config, input.signer)) refuse("TeamKeyOpensHouse");
  // The admin opens no campaign (2026-10-26): the key that decides a contest never created what it decides.
  if (input.signer === config.admin) refuse("AdminOpensNoCampaign");
  if (config.operatingLevel === OperatingLevel.EntriesHalted) refuse("OpenWhilePaused");
  requireKindEnabled(kind, config.switches.kindsEnabled);
  requireTierOffered(tier, config.tiers.count);
  if (args.expectedParamsVersion !== config.paramsVersion) refuse("CreationParamsChanged");
  const now = clock.unixTimestamp;
  checkDuration(now, args.deadlineAt, config.schedule);
  const closeAt = entriesCloseAt(now, args.deadlineAt, config.schedule);
  if (closeAt <= now) refuse("ScheduleOutOfRange");
  const review = reviewWindowSecs(now, args.deadlineAt, config.schedule);
  const priceExponent = validateKind({
    kind,
    metric: input.metric ?? absent(input.metricAddress),
    sponsoredAddress: kind === ReaderKind.PriceTouch ? await sponsoredPriceAddress(args.feedId) : null,
    feedId: args.feedId,
    direction,
    target: args.target,
    maxAge: config.params.campaignMaxAge,
    epoch: args.epoch,
    deadlineAt: args.deadlineAt,
    clock,
    epochSchedule: input.epochSchedule ?? MAINNET_EPOCH_SCHEDULE,
    voteStake: input.voteStake ?? null,
    curveConfig:
      input.curveConfigAddress === undefined ? null : (input.curveConfig ?? absent(input.curveConfigAddress)),
    dbcMinGraduationLamports: build.dbcMinGraduationLamports ?? DBC_MIN_GRADUATION_LAMPORTS.real,
  });
  const price = readSolUsdPrice(input.solUsd ?? absent(SOL_USD_ACCOUNT), clock, config.params);
  // The charge fails closed (`checks::paid_tier_has_terms`): a paid tier without terms is never free.
  const terms = tierTerms(config, tier);
  if (terms === null) return refuse("TierUnknown");
  const payment = chargeAt({ usd: BigInt(terms.priceUsd), prizeBps: terms.prizeBps }, price, args.maxLamports);
  const minEntry = minEntryLamports(BigInt(config.params.minEntryUsd), price);
  requireCreatable(input.campaignAccount);
  requireCreatable(input.vaultAccount);
  const key = questionKey(
    { ...args, kind, direction, metricAccount: input.metricAddress, currency: Currency.Sol },
    config.schedule.questionDeadlineGridSecs,
  );
  requireNewQuestion(input.questionAccount);
  return {
    ok: true,
    tier,
    entriesCloseAt: closeAt,
    reviewWindowSecs: review,
    minEntryLamports: minEntry,
    priceExponent,
    payment,
    questionKey: key,
    question: await questionAddress(key),
  };
}

/**
 * The preview's verdict on an opening: what the program would store and charge, or the first refusal
 * the program would return for the same inputs, with its row of TP 3.4.10.
 */
export async function validateOpenCampaign(input: OpenCampaignCheckInput): Promise<OpenCampaignCheck> {
  try {
    return await check(input);
  } catch (error) {
    if (isRefusal(error)) return { ok: false, refusal: error, row: rowOf(error.errorName) };
    throw error;
  }
}
