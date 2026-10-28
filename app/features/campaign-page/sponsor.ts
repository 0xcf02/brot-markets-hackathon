/**
 * Purpose: the added prizes' rules as the campaign page shows them (V5-PROGRAM-SPEC 1.0.5 §5.5; Sprint 34), pure: who
 *          may add one now and within which US$ range (a third party from the config's `sponsor_min_usd` to
 *          `sponsor_max_usd` while places are left; the creator its own, from the minimum entry up to the code's
 *          ceiling, outside the sponsors' count; never the admin or a team key; only while the campaign is Open,
 *          entries are open and not paused, and the SPONSOR switch is on), the typed amount parsed, and the showcase's
 *          brackets by the largest sponsorship of a campaign, aligned with the per-sponsor cap [AC]. The SDK's
 *          `prepareSponsorPrize` checks it all again in the program's order before anything is signed.
 * Version: 0.1.0
 * Sprint:  34 (the site for v5)
 */
import {
  CREATOR_PRIZE_MAX_USD,
  FEATURES,
  isTeamKey,
  OperatingLevel,
  Status,
  type Campaign,
  type GlobalConfig,
} from "@brot/sdk/read";

export type PrizeWindow =
  | { open: false; why: "closed" | "off" | "judge" | "full" | "added" | "noWallet" }
  | { open: true; creator: boolean; min: bigint; max: bigint; left: number };

/** Whether `wallet` may add a prize to `c` now, and its range in whole US$. */
export function prizeWindowOf(a: {
  campaign: Campaign;
  config: GlobalConfig;
  wallet: string | null;
  now: bigint;
  /** The wallets with a prize on this campaign already (one each). */
  sponsors: ReadonlySet<string>;
}): PrizeWindow {
  const { campaign: c, config } = a;
  if (c.status !== Status.Open || a.now >= c.entriesCloseAt || config.operatingLevel !== OperatingLevel.Normal)
    return { open: false, why: "closed" };
  if ((config.switches.featuresEnabled & FEATURES.sponsor) === 0) return { open: false, why: "off" };
  if (a.wallet === null) return { open: false, why: "noWallet" };
  if (a.wallet === config.admin || isTeamKey(config, a.wallet)) return { open: false, why: "judge" };
  if (a.sponsors.has(a.wallet)) return { open: false, why: "added" };
  const left = Math.max(0, config.limits.maxSponsors - c.sponsorsCount);
  if (a.wallet === c.creator) return { open: true, creator: true, min: 1n, max: CREATOR_PRIZE_MAX_USD, left };
  if (left === 0) return { open: false, why: "full" };
  return { open: true, creator: false, min: config.limits.sponsorMinUsd, max: config.limits.sponsorMaxUsd, left };
}

/** Whole US$ as typed ("1,500" or "1500"), within the window's range; `null` otherwise. */
export function usdOf(text: string, window: Extract<PrizeWindow, { open: true }>): bigint | null {
  const plain = text.trim().replace(/,(?=\d{3}(\D|$))/g, "");
  if (!/^\d{1,9}$/.test(plain)) return null;
  const usd = BigInt(plain);
  return usd >= window.min && usd <= window.max ? usd : null;
}

/**
 * The showcase's brackets [AC]: a third of the way and two thirds of the way up the sponsors' range, so with the
 * defaults (US$500 to 5,000) they read US$500 to 1,999, US$2,000 to 3,499 and US$3,500 to 5,000, the cap per sponsor
 * closing the last. Each campaign is placed by its largest third-party sponsorship.
 */
export function bracketsOf(min: bigint, max: bigint): { from: bigint; to: bigint }[] {
  const step = (max - min) / 3n;
  const round = (v: bigint) => (v / 500n) * 500n || v;
  const a = round(min + step);
  const b = round(min + 2n * step);
  return [
    { from: min, to: a - 1n },
    { from: a, to: b - 1n },
    { from: b, to: max },
  ];
}

/** The index of the bracket `usd` falls in, or `-1` outside every one. */
export const bracketOf = (usd: bigint, brackets: readonly { from: bigint; to: bigint }[]): number =>
  brackets.findIndex((b) => usd >= b.from && usd <= b.to);
