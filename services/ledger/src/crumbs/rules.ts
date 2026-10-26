/**
 * Purpose: the Crumbs rules, in one place, each with its label (V5-PROGRAM-SPEC 1.0 §5.8, §9.3; flows §3.10; D18;
 *          Sprint 32): 1 Crumb per US$1 of on-time losing entries, from the `usd_micros` the program locked at entry,
 *          none for seeder joins, voucher-funded amounts or refunds, a seeder wallet's plain entries earning as anyone's
 *          [FD, decision B]; counted per campaign and wallet, rounded down to the whole Crumb [PROP: W0-B's formula,
 *          so each campaign's Crumbs can be checked on their own]; with no expiry [PROP: v5 names none; the 90 days of
 *          the v2 plan were for points]; redeemed weekly, 1,000 Crumbs for a US$2 entry voucher valid 60 days (the
 *          program's `voucher_validity_secs`) [FD], from a fund of at most 10% of the week's fees [FD], the week's fee
 *          being the fee base of the Split campaigns collected in it (statements/campaigns.ts) [PROP, W0-B §7.3]; a
 *          wallet's redemptions of one week become one voucher, the pipeline paying one line per wallet [PROP]; the
 *          queue is first come, first served, and a redemption that does not fit waits for the next week [PROP]. The
 *          signed messages' validity and the routes' rate limits are working values [PROP]. The snapshot of 2027-03-16
 *          is a draft, not a promise [FD]. The value of Crumbs approved by the lawyer is a G-people item: these are
 *          the decided values, built as decided, waiting for it.
 * Version: 0.0.1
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

/** What a signed message names, so a signature for one cluster or purpose never serves another. */
export const MESSAGE_DOMAIN = "brot.markets";
/** How long a challenge may be signed and sent back, in seconds [PROP]. */
export const CHALLENGE_SECONDS = 300;
/** At most this many live challenges per wallet; a new one drops the oldest, so no one can lock a wallet out [PROP]. */
export const CHALLENGES_PER_WALLET = 5;

/** A limit: at most `count` in any window of `seconds`. */
export type Limit = { count: number; seconds: number };

/** Rate limits [PROP]: each route as a whole, and one wallet's successful reads or redemptions. */
export const LIMITS: Readonly<Record<"challenge" | "balance" | "redeem", { total: Limit; perWallet?: Limit }>> = {
  challenge: { total: { count: 600, seconds: 60 } },
  balance: { total: { count: 600, seconds: 60 }, perWallet: { count: 20, seconds: 3_600 } },
  redeem: { total: { count: 120, seconds: 60 }, perWallet: { count: 10, seconds: 3_600 } },
};

export const CRUMBS_RULES = "crumbs-rules/1";
