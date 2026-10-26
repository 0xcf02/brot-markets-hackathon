/**
 * Purpose: the Crumbs rules, in one place, each with its label (V5-PROGRAM-SPEC 1.0 §5.8, §9.3; flows §3.10; D18;
 *          Sprint 32): 1 Crumb per US$1 of on-time losing entries, from the `usd_micros` the program locked at entry,
 *          none for seeder joins, voucher-funded amounts or refunds, a seeder wallet's plain entries earning as
 *          anyone's [FD, decision B]; counted per campaign and wallet, rounded down to the whole Crumb [PROP: W0-B's
 *          formula, so each campaign's Crumbs can be checked on their own]; with no expiry [PROP: v5 names none; the 90
 *          days of the v2 plan were for points]; redeemed weekly, 1,000 Crumbs for a US$2 entry voucher valid 60 days
 *          (the program's `voucher_validity_secs`) [FD], from a fund of at most 10% of the week's fees [FD], the week's
 *          fee being the fee base of the Split campaigns collected in it (statements/campaigns.ts) [PROP, W0-B §7.3]; a
 *          wallet's placements of one week become one voucher, the pipeline paying one line per wallet [PROP]; the
 *          queue is first come, first served, placed by 1,000-Crumb units so a large redemption spreads over weeks
 *          [PROP]. The signed messages' validity and the routes' rate limits are working values [PROP]. The snapshot of
 *          2027-03-16 is a draft, not a promise [FD]. The lawyer approved Crumbs having value (spec §5.8, [FD
 *          2026-10-25]); the amounts built here are the decided ones.
 * Version: 0.1.0 (the review: placement by unit, limits per client, no challenge stored per wallet)
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */
import type { Rate } from "../bd/rules";

/** Micro-dollars of losing entries per Crumb: 1 Crumb per US$1 [FD]. */
export const USD_MICROS_PER_CRUMB = 1_000_000n;

/** Crumbs per voucher, and the voucher's value in micro-dollars: 1,000 Crumbs make a US$2 voucher [FD]. */
export const CRUMBS_PER_VOUCHER = 1_000;
export const VOUCHER_USD_MICROS = 2_000_000n;

/** The week's fund: at most 10% of the week's fees [FD]. */
export const FUND_RATE: Rate = { num: 1n, den: 10n };

/** The snapshot of the airdrop list, a draft and not a promise [FD]: 2027-03-16, at 00:00 UTC [PROP]. */
export const SNAPSHOT_AT = "2027-03-16T00:00:00Z";

/** The domain a signed message names first, so a wallet can tell a page that is not Brot's. */
export const MESSAGE_DOMAIN = "brot.markets";
/** How long a challenge may be signed and sent back, in seconds [PROP]. */
export const CHALLENGE_SECONDS = 300;

/** A limit: at most `count` in any window of `seconds`. */
export type Limit = { count: number; seconds: number };

/**
 * Rate limits [PROP]: per client first (the read API names its client in `x-brot-client`, an opaque key it derives,
 * never an address; a loopback caller without it is one client), counted before anything is read; then, only for an
 * answer that verified (the second review: garbage or a bad signature never spends them), the wallet's own and, only
 * for a wallet with Crumbs inputs, each route's shared budget (the third review: a throwaway key verifies too), neither
 * counted unless both have room. Issuing a challenge keeps no state, so it has no shared budget.
 */
export const LIMITS: Readonly<
  Record<"challenge" | "balance" | "redeem", { perClient: Limit; total?: Limit; perWallet?: Limit }>
> = {
  challenge: { perClient: { count: 30, seconds: 60 } },
  balance: {
    ...{ perClient: { count: 30, seconds: 60 }, total: { count: 1_200, seconds: 60 } },
    perWallet: { count: 20, seconds: 3_600 },
  },
  redeem: {
    ...{ perClient: { count: 10, seconds: 60 }, total: { count: 300, seconds: 60 } },
    perWallet: { count: 10, seconds: 3_600 },
  },
};

/** The clients the limiter keeps apart [PROP]; past it, a new client counts in one of the hashed buckets. */
export const MAX_CLIENTS = 10_000;
/** The buckets new clients share past `MAX_CLIENTS` [PROP], each picked by a salted hash of the client's name. */
export const OVERFLOW_BUCKETS = 1_024;

export const CRUMBS_RULES = "crumbs-rules/1";
