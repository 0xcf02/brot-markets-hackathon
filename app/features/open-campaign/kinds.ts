/**
 * Purpose: the eight templates of the creation box (D-k; P1 §4.2; TP §3.4.10 row 1), one per kind: its reader kind, the
 *          template id a link may name, what the account slot is, the program that must own it, the target's unit, and
 *          what the kind waits for while it is switched off. Since Sprint 24 the config's `kinds_enabled` decides at
 *          run time which kinds open (V5-PROGRAM-SPEC section 5.12): `StakeAtLeast` stays off until its devnet YES,
 *          `DbcGraduated` (a Meteora launch curve's graduation) and `PoolPriceAverage` (a token's average in its Raydium
 *          pool, Sprint 43) on mainnet until their audits, and the box says so from the config it read, never from the
 *          build. The words a creator reads (the slot, the owner) come from copy.ts.
 * Version: 0.5.0 (Sprint 43: the pool average; 0.4.0, Sprint 24's review: the kind switch read from the config)
 * Sprint:  19 (site: open a campaign); the sixth kind's site; 24; 43
 */
import { creatorCanControl, ReaderKind } from "@brot/sdk/read";

import type { OpenKindName } from "./kind-name";
import { KIND_WORDS, WHAT } from "./copy";

/**
 * How a target is typed: a price in US$, a raw whole number (a supply, a liquidity), SOL, or (Sprint 43) a price per
 * token in its pool's quote, SOL or USDC (pool-target.ts).
 */
export type TargetUnit = "usd" | "raw" | "sol" | "quote";

export type Template = {
  kind: OpenKindName;
  readerKind: ReaderKind;
  /** The id a prefill link names (`?t=`); never stored, never sent. */
  id: string;
  /** What the account slot holds; the price kind's account is derived from its feed. */
  slot: string | null;
  /** The program the reader checks first (owner), in words. */
  owner: string;
  unit: TargetUnit;
  /** Read at the start of a named epoch. */
  epoch: boolean;
  /**
   * What the kind waits for while `kinds_enabled` keeps it off: a devnet YES (`StakeAtLeast`; before its bit goes on,
   * pass the vote account's epoch stake to `checkBox` and the SDK's preparation, the Sprint 19 review's L9), the
   * audits (`DbcGraduated` on mainnet), or nothing named.
   */
  waitsFor: "devnet-yes" | "audits" | null;
  /** The words the typeahead matches, lower case. */
  words: readonly string[];
};

export const TEMPLATES: readonly Template[] = [
  {
    kind: "price",
    readerKind: ReaderKind.PriceTouch,
    id: "price-touch",
    slot: KIND_WORDS.price.slot,
    owner: KIND_WORDS.price.owner,
    unit: "usd",
    epoch: false,
    waitsFor: null,
    words: ["price", "touch", "reach", "hit", "fall", "drop", "above", "below", "usd", "dollar", "pyth", "feed"],
  },
  {
    kind: "burn",
    readerKind: ReaderKind.SupplyAtMost,
    id: "supply-burn",
    slot: KIND_WORDS.burn.slot,
    owner: KIND_WORDS.burn.owner,
    unit: "raw",
    epoch: false,
    waitsFor: null,
    words: ["supply", "burn", "burned", "burning", "token", "mint", "circulating"],
  },
  {
    kind: "lock",
    readerKind: ReaderKind.DammV2LockedAtLeast,
    id: "meteora-lock",
    slot: KIND_WORDS.lock.slot,
    owner: KIND_WORDS.lock.owner,
    unit: "raw",
    epoch: false,
    waitsFor: null,
    words: ["lock", "locked", "liquidity", "lp", "meteora", "damm", "pool", "permanent"],
  },
  {
    kind: "pool",
    readerKind: ReaderKind.StakePoolTvlAtLeast,
    id: "stake-pool",
    slot: KIND_WORDS.pool.slot,
    owner: KIND_WORDS.pool.owner,
    unit: "sol",
    epoch: true,
    waitsFor: null,
    words: ["stake", "pool", "staking", "lst", "tvl", "deposit", "epoch"],
  },
  {
    kind: "stake",
    readerKind: ReaderKind.StakeAtLeast,
    id: "validator-stake",
    slot: KIND_WORDS.stake.slot,
    owner: KIND_WORDS.stake.owner,
    unit: "sol",
    epoch: true,
    waitsFor: "devnet-yes",
    words: ["validator", "vote", "stake", "staked", "delegate", "delegation", "epoch", "active"],
  },
  {
    kind: "curve",
    readerKind: ReaderKind.DbcGraduated,
    id: "dbc-graduation",
    slot: KIND_WORDS.curve.slot,
    owner: KIND_WORDS.curve.owner,
    unit: "sol",
    epoch: false,
    waitsFor: "audits",
    words: ["graduate", "graduation", "curve", "bonding", "dbc", "launch", "launchpad", "meteora", "migrate", "fill"],
  },
  {
    // Catalogue V3: Pyth's first price at or after the deadline ("closes above", "up or down"); devnet only.
    kind: "close",
    readerKind: ReaderKind.PriceAtClose,
    id: "price-close",
    slot: KIND_WORDS.close.slot,
    owner: KIND_WORDS.close.owner,
    unit: "usd",
    epoch: false,
    waitsFor: "audits",
    words: ["close", "closes", "closing", "up", "down", "settle", "settles", "end", "ends", "flash", "minutes", "hour"],
  },
  {
    // Sprint 43: a token's average price in its Raydium CPMM pool; on mainnet its switch stays off until its audit.
    kind: "average",
    readerKind: ReaderKind.PoolPriceAverage,
    id: "pool-average",
    slot: KIND_WORDS.average.slot,
    owner: KIND_WORDS.average.owner,
    unit: "quote",
    epoch: false,
    waitsFor: "audits",
    words: ["average", "raydium", "cpmm", "token", "memecoin", "meme", "sustained", "holds", "stays", "twap"],
  },
];

export type Opens = "now" | "after-devnet-yes" | "after-audits" | "off";

/**
 * Whether the kind opens, from the config's `kinds_enabled` (`null` until it is read: then a kind waiting for a devnet
 * YES shows as waiting and every other as open, devnet's initialization file).
 */
export function opensIn(t: Template, kindsEnabled: number | null): Opens {
  const on = kindsEnabled === null ? t.waitsFor !== "devnet-yes" : ((kindsEnabled >>> t.readerKind) & 1) === 1;
  if (on) return "now";
  return t.waitsFor === "audits" ? "after-audits" : t.waitsFor === "devnet-yes" ? "after-devnet-yes" : "off";
}

/** When a template opens, as the kind lists say it. */
export const opensText = (t: Template, kindsEnabled: number | null): string =>
  ({
    now: WHAT.opensNow,
    "after-devnet-yes": WHAT.opensLater,
    "after-audits": WHAT.opensAfterAudits,
    off: WHAT.opensOff,
  })[opensIn(t, kindsEnabled)];

export const templateOf = (kind: OpenKindName): Template => TEMPLATES.find((t) => t.kind === kind) as Template;
export const templateById = (id: string | null | undefined): Template | null =>
  TEMPLATES.find((t) => t.id === id) ?? null;

/** Every kind but price: whoever opened can push the number (BR-26, BP-14), a curve's by paying the rest of it. */
export const creatorCanPush = (kind: OpenKindName): boolean => creatorCanControl(templateOf(kind).readerKind);
