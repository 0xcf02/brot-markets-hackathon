/**
 * Purpose: the pieces of the creation box's preview that read what the box fetched, as pure values (Sprint 19): the
 *          listed feeds with their state read live (TP §3.4.10 row 4) and a feed's price now, a raw amount with its
 *          unit, the account slot's state (row 2; a curve's with the config its pool names; a pool-average campaign's
 *          with its pool's four accounts, pool-check.ts), how the preview names the account (a curve by its ticker,
 *          never its address alone), and the list card the campaign will have with no entry yet, built from the
 *          arguments the transaction carries.
 * Version: 0.4.0 (Sprint 43: a pool's slot; 0.3.1, the curve's name; 0.3.0, the sixth kind's curve)
 * Sprint:  19 (site: open a campaign); the sixth kind's site; 43
 */
import { shortAddress, type OpenArgs } from "@brot/sdk/read";

import { curveName } from "../campaigns/curve-name";
import { formatTarget, type SentenceInput } from "../campaigns/sentence";
import type { Card } from "../campaigns/model";
import { ageText } from "../campaign-page/format";
import { accountState, feedState, type AccountState } from "./account-check";
import { KIND_WORDS, SLOTS } from "./copy";
import { refusalCopy } from "./copy-refusals";
import type { Draft } from "./draft";
import { poolState } from "./pool-check";
import { FEED_CLUSTER, type BoxWorld, type DraftAccounts } from "./reads";
import { isFeedKind } from "../campaign-page/proof";

/** A price in US$ with the feed's own exponent, as the page writes a target. */
export const usd = (price: bigint, exponent: number) => `US$${formatTarget(price, exponent)}`;
/** Basis points as a short percentage: 1,000 → "10%", 50 → "0.5%". */
export const pct = (bps: number) => `${bps / 100}%`;

/** A raw amount with its unit (the copy review, M8): burn and lock targets are raw units, not tokens. */
export const withUnit = (kind: Draft["kind"], text: string) =>
  KIND_WORDS[kind].unit && KIND_WORDS[kind].unit !== "SOL" ? `${text} ${KIND_WORDS[kind].unit}` : text;

/** The feed's price now, when its sponsored account is fresh enough to back a campaign (row 4). */
export function priceReading(world: BoxWorld | null, feedHex: string | null) {
  if (!world?.config) return null;
  const feed = world.feeds.find((f) => f.hex === feedHex);
  const state = feed ? feedState(feed.account, feed.hex, world.clock, world.config.params.campaignMaxAge) : null;
  return state?.ok ? state.reading : null;
}
export type PriceReading = NonNullable<ReturnType<typeof priceReading>>;

/** One listed feed in the asset slot: its symbol, its price now, its state (row 4) and whether it can back a campaign. */
export type FeedOption = { hex: string; symbol: string; price: string | null; tag: string; usable: boolean };

/** The account slot's read: still checking, failed, or the reader's answer. */
export type SlotRead = { status: "checking" } | { status: "failed" } | { status: "read"; state: AccountState };

/** The listed feeds as the asset slot shows them: usable ones first, each with its price and state now. */
export function feedOptions(world: BoxWorld | null): FeedOption[] {
  if (!world?.config) return [];
  const maxAge = world.config.params.campaignMaxAge;
  const options = world.feeds.map((f): FeedOption => {
    const state = feedState(f.account, f.hex, world.clock, maxAge);
    if (state.ok)
      return {
        hex: f.hex,
        symbol: f.symbol,
        price: usd(state.reading.price, state.reading.exponent),
        tag: SLOTS.fresh(ageText(state.ageSeconds)),
        usable: true,
      };
    const tag = state.problem === "missing" ? SLOTS.noAccount : refusalCopy(state.problem).tag;
    return { hex: f.hex, symbol: f.symbol, price: null, tag, usable: false };
  });
  return options.sort((a, b) => Number(b.usable) - Number(a.usable) || a.symbol.localeCompare(b.symbol));
}

/** How the preview names the draft's account: a curve as its sentence does (curve-name.ts), the others by address. */
export function accountShown(kind: Draft["kind"], input: SentenceInput): string | null {
  if (!input.metricAccount) return null;
  return kind === "curve" ? (input.accountName ?? curveName(input.metricAccount)) : shortAddress(input.metricAccount);
}

/** The account slot's state: checking until the read for this exact address is back, then the reader's answer. */
export function slotReadOf(
  draft: Draft,
  accounts: (Pick<DraftAccounts, "metric"> & Partial<Pick<DraftAccounts, "curveConfig" | "pool">>) | null,
  read: boolean,
  epoch: bigint | null,
  world: BoxWorld | null = null,
): SlotRead {
  if (isFeedKind(draft.kind) || !read) return { status: "checking" };
  if (accounts === null) return { status: "failed" };
  if (draft.kind === "average") {
    // Sprint 43: the pool's checks need the config, the clock and SOL/USD, so they wait for the box's first read.
    if (!world?.config) return { status: "checking" };
    const ctx = {
      config: world.config,
      clock: world.clock,
      solUsd: world.solUsd,
      mainnetBuild: FEED_CLUSTER === "mainnet",
    };
    const read = poolState(accounts.metric, accounts.pool ?? null, ctx);
    if (read.ok)
      return { status: "read", state: { state: "ok", value: read.pool.spot, measured: "now", pool: read.pool } };
    return {
      status: "read",
      state: read.refusal === "missing" ? { state: "missing" } : { state: "refused", refusal: read.refusal },
    };
  }
  const config = accounts.curveConfig?.account ?? null;
  return { status: "read", state: accountState(draft.kind, accounts.metric, epoch ?? 0n, config) };
}

/** The list's card for the campaign the arguments open, before any entry (spec 3.12, "as it will appear"). */
export function cardOf(a: {
  args: OpenArgs;
  /** The sentence's own fields: the account, the feed, the target and its direction, as the list's card reads them. */
  input: SentenceInput;
  kind: string;
  title: string;
  asset: string | null;
  creator: string | null;
  team: boolean;
  prize: bigint;
  opensAt: bigint | null;
  entriesClose: bigint | null;
}): Card {
  return {
    id: a.args.id.toString(),
    address: "",
    kind: a.kind,
    state: "open",
    title: a.title,
    asset: a.asset,
    creator: a.creator ?? "",
    creatorIsTeam: a.team,
    potLamports: 0n,
    yesLamports: 0n,
    noLamports: 0n,
    prizeLamports: a.team ? 0n : a.prize,
    money: a.args.currency === 1 ? "USDC" : "SOL",
    yesShare: null,
    entries: 0,
    group: 2,
    listed: true,
    opensAt: a.opensAt,
    entriesCloseAt: a.entriesClose,
    deadlineAt: a.args.deadlineAt,
    reviewEndsAt: null,
    estYesBps: null,
    estNoBps: null,
    chip: "open",
    stateLine: null,
    metricAccount: a.input.metricAccount ?? "",
    feedId: a.input.feedIdHex ?? "",
    target: a.args.target,
    direction: a.input.direction === "Below" ? "Below" : a.input.direction === "Above" ? "Above" : "unknown",
    priceExponent: a.input.priceExponent ?? 0,
    outcome: "None",
    resolvedAt: null,
  };
}
