/**
 * Purpose: `validateOpenCampaign`, the SDK's mirror of `user_open_campaign`'s rules (TP 3.4.10, V5-PROGRAM-SPEC
 *          sections 5.1, 5.4, 5.9, 5.11 and 5.12) for the preview: from the arguments, the config, the chain's clock
 *          and the accounts the opening reads, the first refusal the program would return, in its order, with its
 *          error and row; or what the opening will store and charge. The program decides (A-10).
 * Version: 0.6.0 (Sprint 46: kinds 9 and 10, the formats section's gate, ../formats.ts; 0.5.1, Sprint 45's fix round:
 *          the input and verdict types in ./open-types.ts; 0.5.0, Sprint 45: P-1c's window, ./open-schedule.ts; 0.4.1,
 *          Sprint 44: the cluster by `clusterFromName`; 0.4.0, Sprint 37b: V1's currency and co-creator)
 * Sprint:  05 (SDK); 24; 25; 37b; 44; 45; 46
 *
 * Order, as programs/brot-markets/src/instructions/campaigns/open_campaign.rs runs it: the argument sizes (row 9);
 * row 1's byte; the canonical arguments and the feed list; the tier byte and the currency byte; the config: no team
 * key (a team key opens only house campaigns), not the admin, row 8's pause, the kind's switch; a paid tier the table
 * offers; the terms the creator saw; V1's co-creator and currency; for kinds 9 and 10 the formats section set and
 * both public bits (`flow::check_question`'s first step, Sprint 46); row 5 from the schedule, entries closing after
 * now, gold and equities inside their weekday window (Sprint 45, the devnet build's); rows 2 to 4 in the kind's
 * reader; row 7, the SOL/USD price (none for USDC), the payment and the minimum entry; row 10, the new campaign and
 * vault; the question marker. tests/sdk/validate-open-*.test.ts feed the program's own refused cases to both.
 */
import { isRefusal, refuse } from "../errors";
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
import { isTeamKey, tierTerms } from "../accounts";
import { questionAddress, sponsoredPriceAddress } from "../pdas";
import { MAINNET_EPOCH_SCHEDULE } from "../chain/epoch";
import { questionKey } from "../math/question";
import { checkOpeningTime } from "./open-schedule";
import { chargeAt, minEntryLamports, readSolUsdPrice } from "../quote";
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
import { absent, requireCreatable, requireNewQuestion } from "./open-accounts";
import { checkV1Opening, chargeUnits, minEntryUnits, openingCurrency } from "./open-v1";
import { rowOf } from "./rows";
import { clusterFromName } from "../clusters";
import { requireFormatsForOpening } from "../formats";
import { viewCake } from "../cake";
import { cakeOfOpening, storedContentHash } from "./cake-open";
import { cakeOpening, reviewFloor } from "./cake-opening";
import type { OpenCampaignCheck, OpenCampaignCheckInput } from "./open-types";

export type { OpenArgs } from "./open-rules";
export type { AccountShape } from "./open-accounts";
export type { OpenCampaignCheck, OpenCampaignCheckInput } from "./open-types";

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
  // Sprint 47: kind 19's `cake_create` runs first in its transaction, so its refusals come first (./cake-open.ts).
  const cake = args.kind === ReaderKind.CakeAnswer ? await cakeOfOpening(input, config, cluster) : null;
  // A team key opens only house campaigns (Sprint 25, P-3): `house_open_campaign`, never this opening.
  if (isTeamKey(config, input.signer)) refuse("TeamKeyOpensHouse");
  // The admin opens no campaign (2026-10-26): the key that decides a contest never created what it decides.
  if (input.signer === config.admin) refuse("AdminOpensNoCampaign");
  if (config.operatingLevel === OperatingLevel.EntriesHalted) refuse("OpenWhilePaused");
  requireKindEnabled(kind, config.switches.kindsEnabled);
  requireTierOffered(tier, config.tiers.count);
  if (args.expectedParamsVersion !== config.paramsVersion) refuse("CreationParamsChanged");
  checkV1Opening(config, input.signer, args, currency, input.coCreatorSigns);
  // Sprint 46 (section 12): kinds 9 and 10 need the formats section set, and a wallet's opening their public bits.
  requireFormatsForOpening(kind, config, false);
  const { closeAt, review } = checkOpeningTime(cluster, kind, args, config.schedule, clock.unixTimestamp);
  const priceExponent = validateKind({
    kind,
    metric: cake?.metric ?? input.metric ?? absent(input.metricAddress),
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
    clusterStake: input.clusterStake ?? null,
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
  // Sprint 47: kind 19's Cake, the would-be one or the metric account given, read as `cake_opening.rs` reads it.
  const cakeNow =
    cake?.cake ?? (kind === ReaderKind.CakeAnswer ? viewCake(input.metric ?? absent(input.metricAddress)) : null);
  if (cakeNow) cakeOpening(cakeNow, { currency, house: false, opener: input.signer, config });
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
    {
      ...{ ...args, kind, direction, metricAccount: input.metricAddress, currency },
      contentHash: cake?.contentHash ?? (cakeNow ? storedContentHash(cakeNow) : undefined),
    },
    config.schedule.questionDeadlineGridSecs,
  );
  requireNewQuestion(input.questionAccount);
  return {
    ok: true,
    tier,
    currency,
    entriesCloseAt: closeAt,
    // Sprint 55: an R3 question's review is at least 24 hours (`cake_opening::review_floor`).
    reviewWindowSecs: reviewFloor(cakeNow, review),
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
