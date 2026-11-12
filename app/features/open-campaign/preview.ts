/**
 * Purpose: what the creation box's preview shows, as pure values (Sprint 19; proposal Appendix B): the sentence and
 *          its gaps (template v1), then the preview's facts, all from the draft and the arguments `checkBox` built for
 *          the transaction, never from what was typed into the search: the value now and "if resolved now", the rule in
 *          the campaign page's words, the money, the creator notice and the list card (preview-parts.ts) as it will
 *          look with no entry yet. A curve is named by its token's ticker, as every page names it.
 * Version: 0.3.1 (the /open redesign: the short rule and the money cells; 0.3.0, Sprint 43: the pool average, its target per token; 0.2.3, Sprint 24's review: the chosen tier's split and share; 0.2.2, the curve's name)
 * Sprint:  19 (site: open a campaign); the sixth kind's site; 43
 */
import { Direction, entriesCloseAt, formatUtc } from "@brot/sdk/read";

import { sentenceOf } from "../campaigns/sentence";
import type { Card } from "../campaigns/model";
import { ruleShort, ruleText } from "../campaign-page/copy";
import { valueText } from "../campaign-page/format";
import { ifResolvedNow, type AccountState } from "./account-check";
import { PREVIEW } from "./copy";
import { CREDIT } from "./copy-v5";
import { MONEY } from "./copy-money";
import { resolveDeadline } from "./draft";
import { creatorCanPush, templateOf } from "./kinds";
import { accountShown, cardOf, pct, priceReading, usd, withUnit } from "./preview-parts";
import type { PriceReading } from "./preview-parts";
import { perToken, sentenceInput, type PreviewInputs } from "./preview-input";
import { poolPriceWithUnit } from "../campaigns/pool-unit";
import { exactSol, shownTerms, usdSplit } from "./quote";
import { isFeedKind } from "../campaign-page/proof";

export type { FeedOption, SlotRead } from "./preview-parts";

export type PreviewFacts = {
  sentence: string;
  complete: boolean;
  /** The value read now and the target, as the page writes them; and what a read now would record. */
  now: { name: string; value: string | null; target: string | null; below: boolean; ifNow: "YES" | "NO" | null };
  rule: string;
  /** The redesign (2026-11-12): the rule in one line, as the campaign page says it; the whole rule in its bubble. */
  ruleShort: string;
  /** The redesign: the money in three cells (the prize in US$ once a tier is chosen, Brot's cut, the creator's share). */
  cells: { prize: string | null; feePct: string; sharePct: string | null };
  account: { address: string; label: string } | null;
  deadlineAt: bigint | null;
  entriesClose: bigint | null;
  creatorNotice: boolean;
  /** Who else can move the number, said to a paying creator next to the creator notice (the adversarial review, M6). */
  othersCanPush: string | null;
  card: Card | null;
  money: string[];
  /** A team key's free opening: no prize, no creator share, nothing but the rent comes back. */
  team: boolean;
  /** Read at the start of a named epoch: a read now decides nothing. */
  epochKind: boolean;
  /** Sprint 43: decided by the median over the window after entries close; a read now decides nothing. */
  windowKind: boolean;
};

export type { PreviewInputs } from "./preview-input";
export { partsOf, sentenceInput } from "./preview-input";

function valueNow(a: PreviewInputs): { value: bigint | null; text: string | null; price: PriceReading | null } {
  const price = isFeedKind(a.draft.kind) ? priceReading(a.world, a.draft.feedHex) : null;
  if (isFeedKind(a.draft.kind))
    return { value: price?.price ?? null, text: price ? usd(price.price, price.exponent) : null, price };
  const state: AccountState | null = a.slot.status === "read" ? a.slot.state : null;
  const value = state?.state === "ok" ? state.value : null;
  const pool = state?.state === "ok" ? state.pool : undefined;
  if (pool) return { value, text: perToken(pool.spot, pool.unit), price: null };
  return {
    value,
    text: value === null ? null : withUnit(a.draft.kind, valueText(a.draft.kind, value, 0)),
    price: null,
  };
}

export function previewFacts(a: PreviewInputs): PreviewFacts {
  const { draft, check, world } = a;
  const input = sentenceInput(a);
  const t = templateOf(draft.kind);
  const below = draft.kind === "burn" || input.direction === "Below";
  const now = valueNow(a);
  const raw = input.target === null ? null : BigInt(input.target);
  const targetText =
    raw === null
      ? null
      : isFeedKind(draft.kind)
        ? input.priceExponent === null
          ? null
          : usd(raw, input.priceExponent)
        : input.poolUnit
          ? poolPriceWithUnit(raw, input.poolUnit)
          : valueText(draft.kind, raw, 0);
  const feed = world?.feeds.find((f) => f.hex === draft.feedHex);
  const shown = accountShown(draft.kind, input);
  const name = isFeedKind(draft.kind) ? (feed?.symbol ?? PREVIEW.theAsset) : (shown ?? PREVIEW.theAccount);
  const shownTarget = targetText === null ? null : withUnit(draft.kind, targetText);
  const deadlineAt = resolveDeadline(draft.deadline, world?.clock.unixTimestamp ?? null);
  let entriesClose: bigint | null = check?.verdict?.ok ? check.verdict.entriesCloseAt : null;
  if (entriesClose === null && deadlineAt !== null && world?.config) {
    try {
      entriesClose = entriesCloseAt(world.clock.unixTimestamp, deadlineAt, world.config.schedule);
    } catch {
      entriesClose = null;
    }
  }
  const named = a.names.find((n) => n.address === input.metricAccount)?.name;
  const account = input.metricAccount
    ? {
        address: input.metricAccount,
        label: isFeedKind(draft.kind)
          ? PREVIEW.priceAccount(feed?.symbol ?? "")
          : PREVIEW.accountOf(named ?? null, t.owner),
      }
    : null;
  const config = world?.config;
  const q = check?.quote ?? null;
  // The tier chosen, its split and share from the config's table (Sprint 24; Sprint 34: no number here).
  const terms = config ? shownTerms(config, check?.args?.tier) : null;
  const split = q && terms ? usdSplit(q.openingUsd, terms.prizeBps) : null;
  // Sprint 34: free only with a Levain credit; a paid opening shows its quote, or "not priced yet" (the reviews, M1).
  const opening = draft.credit
    ? CREDIT.free
    : q && split
      ? PREVIEW.opening(exactSol(q.paid), split.total, split.prize, split.fee)
      : MONEY.notPriced;
  const money = [
    opening,
    ...(q && !draft.credit ? [PREVIEW.most(exactSol(q.maxLamports))] : []),
    MONEY.onEntries(pct(config?.params.feeBps ?? 1_000), pct(terms?.creatorShareBps ?? 100)),
  ];
  const tierUsd = /^\d+$/.test(draft.usd) ? BigInt(draft.usd) : null;
  const prizeUsd = split?.prize ?? (tierUsd !== null && terms ? usdSplit(tierUsd, terms.prizeBps).prize : null);
  const ruleTerms = {
    kind: draft.kind,
    // A curve's own name already holds a reviewed one; the other kinds put a reviewed name before the address.
    name: isFeedKind(draft.kind)
      ? (feed?.symbol ?? PREVIEW.gaps.asset)
      : ((draft.kind === "curve" ? shown : (named ?? shown)) ?? PREVIEW.gaps.account),
    target: targetText ?? PREVIEW.gaps.target,
    below,
    deadline: deadlineAt === null ? PREVIEW.gaps.deadline : formatUtc(deadlineAt),
    epoch: draft.epoch || PREVIEW.gaps.epoch,
  };
  const args = check?.args ?? null;
  const card: Card | null = args
    ? cardOf({
        args,
        input,
        kind: input.kind,
        title: sentenceOf(input),
        asset: feed?.symbol ?? null,
        creator: a.wallet,
        team: false,
        prize: draft.credit ? 0n : (q?.prize ?? 0n),
        opensAt: world?.clock.unixTimestamp ?? null,
        entriesClose,
      })
    : null;
  return {
    sentence: sentenceOf(input),
    complete: check?.verdict?.ok === true,
    now: {
      name,
      value: now.text,
      target: shownTarget,
      below,
      ifNow: ifResolvedNow({
        kind: draft.kind,
        target: raw,
        direction: input.direction === "Below" ? Direction.Below : Direction.Above,
        price: now.price,
        value: now.value,
      }),
    },
    rule: ruleText(ruleTerms),
    ruleShort: ruleShort(ruleTerms),
    cells: {
      prize: draft.credit ? "US$0" : prizeUsd,
      feePct: pct(config?.params.feeBps ?? 1_000),
      sharePct: terms ? pct(terms.creatorShareBps) : null,
    },
    account,
    deadlineAt,
    entriesClose,
    creatorNotice: creatorCanPush(draft.kind),
    othersCanPush: isFeedKind(draft.kind) ? null : PREVIEW.othersCanPush[draft.kind],
    card,
    money,
    team: false,
    epochKind: t.epoch,
    windowKind: draft.kind === "average",
  };
}
