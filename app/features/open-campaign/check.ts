/**
 * Purpose: the creation box's verdict on every change (Sprint 19 DoD; A-10, X0.7): the draft turned into the exact
 *          arguments the transaction will carry (`OpenArgs`, with the drawn id, the quote's `max_lamports` and the
 *          config's terms version), then the SDK's `validateOpenCampaign`, the mirror of `user_open_campaign` in the
 *          program's order, whose first refusal is shown in its place with its own message (copy-refusals.ts); then what
 *          the box stops on its own: a missing field, the 10 minutes a transaction needs to land, the site's switch, the
 *          wallet and its balance. A paid opening is priced from its amount alone, from the first screen. Each verdict
 *          names the draft it is for, so a click acts only on the verdict of what is on screen. Pure: the program
 *          decides, the box only mirrors it. A graduation campaign's target is its curve's threshold, never typed.
 *          Since Sprint 34: v5's own stops (check-v5.ts), the duration from the program's minimum, no team variant;
 *          since Sprint 43, a pool-average campaign's target per token in its pool's quote, and its pool's accounts.
 * Version: 0.5.0 (Sprint 43: the pool average; 0.4.1, Sprint 37b: USDC and a co-creator; 0.4.0, Sprint 34; 0.3.0,
 *          the sixth kind; 0.2.0, the Sprint 19 reviews)
 * Sprint:  19 (site: open a campaign); the sixth kind's site; 43
 */
import {
  SYSTEM_PROGRAM_ID,
  U64_MAX,
  validateOpenCampaign,
  type OpenArgs,
  type OpenCampaignCheck,
  type OpeningCredits,
  type OpeningQuote,
} from "@brot/sdk/read";
import type { OpeningChoice } from "@brot/sdk/tx";

import { KIND_NAME } from "../campaign-page/copy";
import { curveThresholdOf } from "./account-check";
import { earlyIssues, feedIssue, issue, missingIssue, refusalIssue, walletIssues, type Issue } from "./check-issues";
import { KIND_WORDS } from "./copy";
import { ISSUES } from "./copy-money";
import { v5Issues, type Duplicate } from "./check-v5";
import { choiceOf, resolveDeadline, tierOfUsd, type Draft } from "./draft";
import { debitOf, quoteNow, usdcQuote } from "./quote";
import { poolUnitOf } from "./pool-check";
import { exponentOf, FEED_CLUSTER, type BoxWorld, type DraftAccounts } from "./reads";
import { isFeedKind } from "../campaign-page/proof";

export type { Issue } from "./check-issues";

export type BoxCheck = {
  /** The draft this verdict is for: a verdict computed for an earlier draft never reaches "Review and sign". */
  draft: Draft | null;
  issues: Issue[];
  priceExponent: number | null;
  choice: OpeningChoice | null;
  args: OpenArgs | null;
  verdict: OpenCampaignCheck | null;
  quote: OpeningQuote | null;
  /** What leaves the wallet now (the payment, the rents, the network fee) and at most; `null` while not priced. */
  total: bigint | null;
  maxTotal: bigint | null;
  /** Sprint 37b: a USDC opening's units from the USDC account (`total` is then the SOL alone); `null` in SOL. */
  units?: bigint | null;
};

export type BoxInputs = {
  draft: Draft;
  world: BoxWorld | null;
  /** The draft's own accounts: its metric account (and a curve's config), and the campaign's address and vault. */
  accounts: DraftAccounts | null;
  readFailed: boolean;
  id: bigint;
  wallet: string | null;
  balance: bigint | null;
  /** The site's own switch (the read API's health, K-11); `null` while unknown. */
  siteAllows: boolean | null;
  /** Sprint 34: the campaign already asking this question, and the wallet's Levain credits record. */
  duplicate?: Duplicate | null;
  credits?: OpeningCredits | null;
};

export async function checkBox(a: BoxInputs): Promise<BoxCheck> {
  const { world, draft } = a;
  const none: BoxCheck = {
    draft,
    issues: [],
    priceExponent: null,
    choice: null,
    args: null,
    verdict: null,
    quote: null,
    total: null,
    maxTotal: null,
  };
  if (!world)
    return {
      ...none,
      issues: [issue("box", a.readFailed ? "block" : "wait", a.readFailed ? ISSUES.readFailed : ISSUES.reading)],
    };
  const config = world.config;
  if (!config) return { ...none, issues: [issue("box", "block", ISSUES.noConfig)] };
  const words = KIND_WORDS[draft.kind];
  const ctx = { owner: words.owner, kind: KIND_NAME[draft.kind], phrase: words.phrase };
  const priceExponent = isFeedKind(draft.kind) ? exponentOf(world, draft.feedHex) : 0;
  const issues: Issue[] = [];
  if (a.siteAllows === false) issues.push(issue("box", "block", ISSUES.site));
  // A paid opening is priced from its amount alone (the copy and adversarial reviews, M1): never "free" by default.
  const tierPrices = config.tiers.tiers.slice(0, config.tiers.count).map((t) => t.priceUsd);
  const tier = tierOfUsd(draft.usd, tierPrices);
  const deadlineAt = resolveDeadline(draft.deadline, world.clock.unixTimestamp);
  const [duplicate, credits] = [a.duplicate ?? null, a.credits ?? null];
  const now = world.clock.unixTimestamp;
  issues.push(...v5Issues({ draft, config, wallet: a.wallet, now, tier, deadlineAt, duplicate, credits }));
  const usdc = draft.currency === "usdc";
  const quoted = tier === null ? null : usdc ? usdcQuote(config, tier) : quoteNow({ config, tier, solUsd: world.solUsd, clock: world.clock });
  const quote = quoted?.ok ? quoted.quote : null;
  // An opening with a credit pays nothing but the rents and the network fee; a USDC one pays its units apart.
  const rents = usdc ? { ...world.rents, vault: world.rents.vault + (world.rents.tokenVault ?? 0n) } : world.rents;
  const debit = debitOf({ quote: draft.credit || usdc ? null : quote, rents });
  const priced = draft.credit || quote !== null;
  const base = {
    ...none,
    priceExponent,
    quote,
    total: priced ? debit.total : null,
    maxTotal: priced ? debit.maxTotal : null,
    units: usdc && !draft.credit && quote ? quote.paid : null, // a credit opening pays no units
  };
  const wallet = () => walletIssues(a.wallet, a.balance, base.maxTotal);
  const feed = world.feeds.find((f) => f.hex === draft.feedHex);
  // A feed the reader refuses before its exponent can be read (row 4) says why, never "reading the price" (M7).
  const feedRefused = isFeedKind(draft.kind) && feed !== undefined && priceExponent === null;
  if (feedRefused) issues.push(feedIssue(feed, world, ctx));
  const curve = draft.kind === "curve" ? (a.accounts?.curveConfig ?? null) : null;
  const curveThreshold = curveThresholdOf(curve?.account ?? null);
  const pool = draft.kind === "average" ? (a.accounts?.pool ?? null) : null;
  const poolUnit = draft.kind === "average" ? poolUnitOf(a.accounts?.metric ?? null, pool) : null; // unread: its slot says why
  const made = choiceOf(draft, {
    priceExponent,
    chainNow: world.clock.unixTimestamp,
    isTeam: false,
    curveThreshold,
    poolUnit,
    tierPrices,
  });
  if (!made.ok) {
    issues.push(...earlyIssues({ config, isTeam: false, quoted, ctx }));
    for (const slot of made.missing)
      if (!((feedRefused || (draft.kind === "average" && !poolUnit)) && slot === "target")) issues.push(missingIssue(slot, draft, priceExponent));
    return { ...base, issues: [...issues, ...wallet()] };
  }
  // While the slot's account is read, the mirror would read it as absent and flash a false refusal (S-3): wait.
  if (!isFeedKind(draft.kind) && a.accounts === null) {
    issues.push(issue("account", "wait", ISSUES.accountWait));
    return { ...base, choice: made.choice, issues: [...issues, ...wallet()] };
  }
  const args: OpenArgs = {
    id: a.id,
    kind: made.choice.kind,
    direction: made.choice.direction ?? 0,
    feedId: made.choice.feedId as Uint8Array,
    target: made.choice.target,
    deadlineAt: made.choice.deadlineAt,
    tier: made.choice.tier,
    maxLamports: quote?.maxLamports ?? (quoted && !quoted.ok ? U64_MAX : 0n),
    epoch: made.choice.epoch ?? 0n,
    expectedParamsVersion: config.paramsVersion,
    currency: made.choice.currency,
    coCreator: made.choice.coCreator?.address,
    coCreatorShareBps: made.choice.coCreator?.shareBps,
  };
  const verdict = await validateOpenCampaign({
    signer: a.wallet ?? SYSTEM_PROGRAM_ID,
    args,
    config,
    clock: world.clock,
    metricAddress: made.choice.metricAccount ?? feed?.address ?? "",
    metric: isFeedKind(draft.kind) ? (feed?.account ?? null) : (a.accounts?.metric ?? null),
    solUsd: world.solUsd,
    campaignAccount: a.accounts?.campaign ?? null,
    vaultAccount: a.accounts?.vault ?? null,
    // The box does not read the question marker: the preparation reads it before anything is signed (Sprint 24).
    questionAccount: null,
    build: { feeds: FEED_CLUSTER },
    epochSchedule: world.epochSchedule,
    voteStake: null,
    ...(curve ? { curveConfigAddress: curve.address, curveConfig: curve.account } : {}),
    ...(pool ? { poolAccounts: pool.accounts } : {}),
  });
  if (!verdict.ok) {
    const refused = refusalIssue(verdict.refusal.errorName, ctx);
    // The program reads an address with no account as the System Program's, empty: say there is none, not whose it is.
    const noAccount = refused.place === "account" && !isFeedKind(draft.kind) && a.accounts?.metric === null;
    // The price kind's account is its feed's: a refusal of it shows by the asset, where the box has a field. A curve's
    // target is its threshold, not typed: a refusal of it (completed, too full) is the pool's, shown by its slot.
    const moved = draft.kind === "curve" && refused.place === "target" ? "account" : refused.place;
    const place = isFeedKind(draft.kind) && refused.place === "account" ? "feed" : moved;
    issues.push(
      noAccount ? { ...refused, text: ISSUES.noAccount[0], tag: ISSUES.noAccount[1] } : { ...refused, place },
    );
  }
  return { ...base, choice: made.choice, args, verdict, issues: [...issues, ...wallet()] };
}

/** The issues of one place, for the slot that shows them. */
export const issuesAt = (check: BoxCheck, place: Issue["place"]) => check.issues.filter((i) => i.place === place);

/** The box can go to "Review and sign": the program's mirror accepts this very draft and nothing else stops it. */
export const readyToReview = (check: BoxCheck, draft: Draft) =>
  check.draft === draft && check.verdict?.ok === true && check.issues.length === 0;
