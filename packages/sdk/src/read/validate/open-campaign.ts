/**
 * Purpose: `validateOpenCampaign`, the SDK's mirror of `user_open_campaign`'s rules (TP 3.4.10, V5-PROGRAM-SPEC
 *          sections 5.1, 5.4, 5.9, 5.11 and 5.12) for the preview: from the arguments, the config, the chain's clock
 *          and the accounts the opening reads, the first refusal the program would return, in its order, with its
 *          error and row; or what the opening will store and charge. The program decides (A-10).
 * Version: 0.4.1 (Sprint 44: the cluster by `clusterFromName`; 0.4.0, Sprint 37b: V1's currency and co-creator; 0.3.1,
 *          2026-10-26: the admin refused; 0.3.0, Sprint 25: a team key refused, and `Tier.None`; 0.2.0, Sprint 24)
 * Sprint:  05 (SDK); 24; 25; 37b; 44
 *
 * Order, as programs/brot-markets/src/instructions/campaigns/open_campaign.rs runs it: the argument sizes (row 9);
 * row 1's byte; the canonical arguments and the feed list; the tier byte and the currency byte; the config: no team
 * key (a team key opens only house campaigns), not the admin, row 8's pause, the kind's switch; a paid tier the table
 * offers; the terms the creator saw; V1's co-creator and currency; row 5 from the schedule, entries closing after
 * now; rows 2 to 4 in the kind's reader; row 7, the SOL/USD price (none for USDC), the payment and the minimum
 * entry; row 10, the new campaign and vault; the question marker. tests/sdk/validate-open-*.test.ts feed the program's
 * own refused cases to both, the slot and data-format ones aside (the SDK's builders cannot produce them).
 */
import { BrotRefusal, isRefusal, refuse } from "../errors";
import {
  Currency,
  DBC_MIN_GRADUATION_LAMPORTS,
  OperatingLevel,
  ReaderKind,
  readsFeed,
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
import { absent, requireCreatable, requireNewQuestion, type AccountShape } from "./open-accounts";
import { checkV1Opening, chargeUnits, minEntryUnits, openingCurrency } from "./open-v1";
import { rowOf } from "./rows";
import { clusterFromName, type Cluster } from "../clusters";

export type { OpenArgs } from "./open-rules";
export type { AccountShape } from "./open-accounts";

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
  /** The target build, devnet's when absent (`clusterFromName`): its feeds, its kinds, its curve floor (85 SOL). */
  build?: { feeds?: Cluster; dbcMinGraduationLamports?: bigint };
  epochSchedule?: EpochSchedule;
  /** `StakeAtLeast` only: the vote account's stake in the current epoch. */
  voteStake?: bigint | null;
  /** `DbcGraduated` only: the account placed after the ten slots (the pool's config), as fetched (`null`: absent). */
  curveConfigAddress?: string;
  curveConfig?: FetchedAccount | null;
  /** `PoolPriceAverage` only: the pool's record, its token's mint and its two vaults, as fetched (Sprint 43). */
  poolAccounts?: readonly FetchedAccount[];
  /** Sprint 37b: whether a named co-creator signs in its slot (`CoCreatorNotSigner`); true unless said. */
  coCreatorSigns?: boolean;
};

/** What the opening will store and charge, or the first refusal with its row of TP 3.4.10. */
export type OpenCampaignCheck =
  | {
      ok: true;
      tier: Tier;
      /** Sprint 37b: the opening's currency; a USDC one's payment and minimum entry are in units. */
      currency: Currency;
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

async function check(input: OpenCampaignCheckInput): Promise<Extract<OpenCampaignCheck, { ok: true }>> {
  const { args, config, clock } = input;
  const build = input.build ?? {};
  const cluster = clusterFromName(build.feeds);
  checkArgumentSizes(args);
  const kind = openingKind(args.kind, cluster);
  const direction = canonicalArguments(kind, args, cluster);
  const tier = openingTier(args.tier);
  const currency = openingCurrency(args.currency);
  if (config === null) return refuse("WrongOwner");
  // A team key opens only house campaigns (Sprint 25, P-3): `house_open_campaign`, never this opening.
  if (isTeamKey(config, input.signer)) refuse("TeamKeyOpensHouse");
  // The admin opens no campaign (2026-10-26): the key that decides a contest never created what it decides.
  if (input.signer === config.admin) refuse("AdminOpensNoCampaign");
  if (config.operatingLevel === OperatingLevel.EntriesHalted) refuse("OpenWhilePaused");
  requireKindEnabled(kind, config.switches.kindsEnabled);
  requireTierOffered(tier, config.tiers.count);
  if (args.expectedParamsVersion !== config.paramsVersion) refuse("CreationParamsChanged");
  checkV1Opening(config, input.signer, args, currency, input.coCreatorSigns);
  const now = clock.unixTimestamp;
  checkDuration(now, args.deadlineAt, config.schedule);
  const closeAt = entriesCloseAt(now, args.deadlineAt, config.schedule);
  if (closeAt <= now) refuse("ScheduleOutOfRange");
  const review = reviewWindowSecs(now, args.deadlineAt, config.schedule);
  const priceExponent = validateKind({
    kind,
    metric: input.metric ?? absent(input.metricAddress),
    sponsoredAddress: readsFeed(kind) ? await sponsoredPriceAddress(args.feedId) : null,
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
    mainnetBuild: cluster === "mainnet",
    pool:
      kind === ReaderKind.PoolPriceAverage
        ? {
            accounts: input.poolAccounts ?? [],
            kindParams: config.kindParams.slots,
            solUsd: () => readSolUsdPrice(input.solUsd ?? absent(SOL_USD_ACCOUNT), clock, config.params),
            usdcMint: config.usdcMint === SYSTEM_PROGRAM_ID ? null : config.usdcMint,
            entriesCloseAt: closeAt,
            mainnetBuild: cluster === "mainnet",
          }
        : null,
  });
  // Sprint 37b: a USDC opening reads no SOL/USD price; its charge and minimum are in units (`usdc_payment`).
  const usdc = currency === Currency.Usdc;
  const price = usdc ? null : readSolUsdPrice(input.solUsd ?? absent(SOL_USD_ACCOUNT), clock, config.params);
  // The charge fails closed (`checks::paid_tier_has_terms`): a paid tier without terms is never free.
  const terms = tierTerms(config, tier);
  if (terms === null) return refuse("TierUnknown");
  const charged = { usd: BigInt(terms.priceUsd), prizeBps: terms.prizeBps };
  const payment = price ? chargeAt(charged, price, args.maxLamports) : chargeUnits(charged, args.maxLamports);
  const minUsd = BigInt(config.params.minEntryUsd);
  const minEntry = price ? minEntryLamports(minUsd, price) : minEntryUnits(minUsd);
  requireCreatable(input.campaignAccount);
  requireCreatable(input.vaultAccount);
  const key = questionKey(
    { ...args, kind, direction, metricAccount: input.metricAddress, currency },
    config.schedule.questionDeadlineGridSecs,
  );
  requireNewQuestion(input.questionAccount);
  return {
    ok: true,
    tier,
    currency,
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
