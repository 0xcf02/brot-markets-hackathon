/**
 * Purpose: the BD (Miller) money rules, in one place, each with its label (V5-PROGRAM-SPEC 1.0 §9.4; flows §3.13,
 *          §5.5; D19, Lucas and Ronaldo on 2026-10-24; Sprint 32): the bands of 10, 13.33, 16.67 and 20% of the fee by
 *          the month's counted volume of the BD's creators (edges at US$100k, 300k and 500k from the launch, [FD
 *          2026-10-26]), the full band applied to the whole month, no cap on the top band and no floor during the
 *          Levain [FD]; the BD referral of 5% of the fee for 90 days, one degree [FD]; at
 *          most 25% of the fee per campaign for the band and the referral together [FD]; the fixed US$1,000, paid in
 *          USDC, in the month after one whose counted volume reached US$1,000,000 [FD]; the sponsor's BD, 10% of Brot's
 *          part of each third-party sponsor prize, on a part Brot keeps [FD 2026-10-27]; and the month-to-month link: a delivery is a new campaign, or a
 *          long one with at least US$2,000 of entries and at least 20 new wallets in the month (the founders' "and":
 *          the entries need not all be the new wallets', bd/delivery.ts); one month without a delivery is the grace,
 *          two in a row end the link [FD]. Every rate is an exact fraction and every amount is rounded down to the
 *          lamport once per campaign, Sprint 14's referral rule (`referrerShareOf`) [PROP]. The 40% cap on everything
 *          taken from the fee is a documented rule only (§9.4, Ronaldo): nothing here adds the programs up.
 * Version: 0.0.3 (Sprint 33: the band edges and the 1/30 steps decided; 0.0.2, the delivery's "and" worded as decided)
 * Sprint:  32 (BD commissions, Levain goals and Crumbs); 33
 */

/** A rate as an exact fraction of an amount. */
export type Rate = { num: bigint; den: bigint };

/** `amount × rate`, rounded down to the lamport (Sprint 14's rule, [PROP]). */
export const partOf = (amount: bigint, rate: Rate): bigint => (amount * rate.num) / rate.den;

const USD = 1_000_000n; // micro-dollars per US$1

/**
 * The bands: up to each edge (included: "up to 100k includes 100k", as recommended), the rate. The four rates are the
 * founders' [FD]; 13.33% and 16.67% are exactly 2/15 and 1/6 of the fee, so the four bands step by 1/30 (3/30, 4/30,
 * 5/30, 6/30) [FD 2026-10-26, answer 4]. The edges are US$100k, 300k and 500k, part of the plan from the launch
 * [FD 2026-10-26, Ronaldo's answer 1: "vamos colocar esse plano para v1, não v2"].
 */
export const BANDS: readonly { upToUsdMicros: bigint | null; rate: Rate; label: string }[] = [
  { upToUsdMicros: 100_000n * USD, rate: { num: 1n, den: 10n }, label: "10%" },
  { upToUsdMicros: 300_000n * USD, rate: { num: 2n, den: 15n }, label: "13.33%" },
  { upToUsdMicros: 500_000n * USD, rate: { num: 1n, den: 6n }, label: "16.67%" },
  { upToUsdMicros: null, rate: { num: 1n, den: 5n }, label: "20%" },
];

/** The band a month's counted volume falls in: the full band, on the whole month [FD "full band, no cap"]. */
export function bandOf(volumeUsdMicros: bigint): (typeof BANDS)[number] {
  return BANDS.find((b) => b.upToUsdMicros === null || volumeUsdMicros <= b.upToUsdMicros)!;
}

/** The BD referral: 5% of the fee [FD], for 90 days from the referred BD's registration [PROP, W0-B's G11]. */
export const REFERRAL_RATE: Rate = { num: 1n, den: 20n };
export const REFERRAL_SECONDS = 90 * 86_400;

/** The band and the referral together, per campaign: at most 25% of the fee [FD]; the referral is cut first [PROP]. */
export const CAMPAIGN_CAP: Rate = { num: 1n, den: 4n };

/** The fixed pay: 1,000 USDC [FD, decision D: paid directly in USDC] for a month whose volume reached US$1M [FD]. */
export const FIXED_PAY_THRESHOLD_USD_MICROS = 1_000_000n * USD;

/** The sponsor's BD: 10% of Brot's part of each third-party sponsor prize, when Brot keeps it [FD 2026-10-27]. */
export const SPONSOR_BD_RATE: Rate = { num: 1n, den: 10n };

/** A delivery's long-campaign test: at least US$2,000 of entries and at least 20 new wallets in the month [FD]. */
export const DELIVERY_MIN_USD_MICROS = 2_000n * USD;
export const DELIVERY_MIN_NEW_WALLETS = 20;

/** One month without a delivery is the grace; this many in a row end the link [FD]. */
export const MISSED_MONTHS_END = 2;

/** The band, the referral and the cap of one campaign's fee base; what the cap cuts, referral first. */
export function campaignShares(fee: bigint, band: Rate, referred: boolean) {
  const cap = partOf(fee, CAMPAIGN_CAP);
  let commission = partOf(fee, band);
  let referral = referred ? partOf(fee, REFERRAL_RATE) : 0n;
  if (commission + referral > cap) referral = cap > commission ? cap - commission : 0n;
  if (commission > cap) commission = cap;
  return { commission, referral, cap };
}

/** The rules' version, carried in every statement, so a statement names the rules it was computed under. */
export const BD_RULES = "bd-rules/1";
