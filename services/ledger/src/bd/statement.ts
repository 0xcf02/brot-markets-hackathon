/**
 * Purpose: the BD (Miller) statement (V5-PROGRAM-SPEC 1.0 §9.4; flows §3.13, §5.5; Sprint 32): from the indexer's
 *          finalized campaigns, the BD registry and the price ledger, what each BD's payout wallet has earned so far,
 *          for the weekly SOL batch and the fixed pay's USDC line (Sprint 31's pipeline, program `bd`). A campaign
 *          counts for the BD its creator was linked to when it was opened (bd/links.ts), in the UTC month it was
 *          finalized, and only as a Split with its fee collected (statements/campaigns.ts). Per BD and month: the
 *          counted volume (statements/joins.ts) picks the band, applied to the fee base of each of the month's
 *          campaigns; the referring BD gets 5% of it while the campaign is finalized within 90 days of the referred
 *          BD's registration; the two together stay within 25% of the campaign's fee (bd/rules.ts). A closed month
 *          whose volume reached US$1,000,000 adds the fixed 1,000 USDC. Each amount goes to the payout wallet in force
 *          when it was earned (the campaign's finalization; the month's last second for the fixed pay) [PROP: a later
 *          wallet change never moves what was earned before, so no amount can reach two wallets]. Nothing is paid
 *          after a BD's contract ended. A month with a join that cannot be valued pays at the band its valued volume
 *          already reaches, a lower bound that only rises, and holds the rest until the price ledger values the join (the
 *          review: holding the whole month made an amount already paid drop out of `earned`); the fixed pay waits for
 *          the valued volume to reach US$1M. A fee that does not match its snapshot and a campaign whose link's life is
 *          unknown are held with their reason; a fee not yet collected waits. Every amount is cumulative and only grows,
 *          so a weekly statement never pays twice: the pipeline pays what is earned less what landed and what is in
 *          flight. `forBd` cuts a statement's detail to what one BD may see. Reads only, but for freezing values.
 *          Since Sprint 37's fix round a USDC campaign is held apart: in no volume and no commission (`USDC_HELD`).
 *          Pots (Sprint 52, the fix round, decision 5): the finalized pots of the BD's linked creators are carried as a SEPARATE
 *          informational list (`pots`, bd/pot-volume.ts) that feeds no band, no commission, no fixed pay and no payout, until the
 *          founders rule on pots; a month holding only pots produces no month line and nothing payable.
 * Version: 0.4.0 (Sprint 52's fix round: pots' volume apart, informational; 0.3.0, Sprint 52: pots' volume in the band; 0.2.0, Sprint 37's fix round: USDC apart; 0.1.0, the review: a held month's
 *          lower bound, the BD's wallets from their time, one BD's detail)
 * Sprint:  32 (BD commissions, Levain goals and Crumbs); 37 (lane s37a, the fix round); 52 (lane qs)
 */
import type { ValuationParams } from "../prices/valuation";
import type { EarnedFile } from "../payouts/earned";
import { FIXED_PAY_UNITS } from "../payouts/usdc";
import type { Store } from "../store";
import { campaignsOf, USDC_HELD, type Campaign } from "../statements/campaigns";
import { earnedFileOf, Sums } from "../statements/earned-file";
import type { AsOf, IndexerFile } from "../statements/facts";
import { countedOf, joinsByOpening } from "../statements/joins";
import { monthEnd, monthOf } from "../statements/time";
import { creatorView } from "./delivery";
import { attributionOf, spansOf, type LinkSpan } from "./links";
import { potVolumes } from "./pot-volume";
import { ownWallets, walletAt, type Bd, type BdRegistry } from "./registry";
import { bandOf, BD_RULES, campaignShares, FIXED_PAY_THRESHOLD_USD_MICROS, REFERRAL_SECONDS } from "./rules";

export type BdInputs = {
  indexer: IndexerFile;
  prices: Store;
  params: ValuationParams;
  asOf: AsOf;
  registry: BdRegistry;
};
export type Held = { bd: string | null; what: string; reason: string };
export type MonthLine = {
  bd: string;
  month: string;
  volume_usd_micros: string;
  band: string;
  closed: boolean;
  fixed_pay_usdc: string;
  held: string | null;
};
/** A pot's month for a BD, INFORMATIONAL: it feeds no band, no commission and no payout (bd/pot-volume.ts). */
export type PotMonthLine = { bd: string; month: string; volume_usd_micros: string; held: string | null };
export type CampaignLine = {
  campaign: string;
  bd: string;
  month: string;
  finalized_slot: number;
  fee_base: string;
  band: string;
  commission: string;
  wallet: string;
  referral: string;
  referrer: string | null;
  referrer_wallet: string | null;
};
export type BdStatement = {
  file: EarnedFile;
  months: MonthLine[];
  campaigns: CampaignLine[];
  /** Sprint 52's fix round: finalized pots' counted volume per BD and month, apart and informational. */
  pots: PotMonthLine[];
  held: Held[];
  waiting: string[];
};

const keyOf = (c: Campaign) => `${c.address}:${c.opening}`;

/** Every campaign the BDs' links bring, finalized as a Split before the BD's end; the held ones apart. */
function attributed(i: BdInputs, campaigns: readonly Campaign[], joins: ReturnType<typeof joinsByOpening>) {
  const out: { c: Campaign; bd: Bd; at: number }[] = [];
  const held: Held[] = [];
  const allSpans = new Map<string, LinkSpan[]>(); // Sprint 52: the pots of a linked creator are attributed by the same spans
  for (const creator of new Set(i.registry.links.map((l) => l.creator))) {
    const view = creatorView(creator, campaigns, joins);
    const spans = spansOf(i.registry, creator, view, i.asOf, i.prices, i.params);
    allSpans.set(creator, spans);
    for (const c of view.campaigns) {
      if (c.finalized?.snapshot.mode !== "Split") continue;
      const a = attributionOf(spans, c.openedAt);
      if (a === null) continue;
      // Sprint 37's fix round: a USDC campaign is listed apart, in no volume and no commission (`USDC_HELD`); since
      // 2026-11-11 any currency but SOL is, an unknown one included (fail closed).
      if (c.currency !== "Sol") held.push({ bd: "held" in a ? null : a.bd, what: keyOf(c), reason: USDC_HELD });
      else if ("held" in a) held.push({ bd: null, what: keyOf(c), reason: a.held });
      else if (c.finalized.at === null) held.push({ bd: a.bd, what: keyOf(c), reason: "finalized with no block time" });
      else {
        const bd = i.registry.bds.get(a.bd)!;
        if (bd.endedAt === null || c.finalized.at < bd.endedAt) out.push({ c, bd, at: c.finalized.at });
      }
    }
  }
  return { out, held, allSpans };
}

export function bdStatement(i: BdInputs): BdStatement {
  const [campaigns, joins] = [campaignsOf(i.indexer), joinsByOpening(i.indexer)];
  const { out, held, allSpans } = attributed(i, campaigns, joins);
  const months = new Map<string, { bd: Bd; month: string; volume: bigint; held: string | null }>();
  // Sprint 52 (fix round): the pots' volume is carried apart (bd/pot-volume.ts): it feeds no month's band, no fixed pay and no payout.
  const potLines = potVolumes(i, allSpans);
  held.push(...potLines.held);
  const pots = [...potLines.months.values()]
    .map((r): PotMonthLine => ({ bd: r.bd.id, month: r.month, volume_usd_micros: r.usdMicros.toString(), held: r.held }))
    .sort((a, b) => (a.bd === b.bd ? (a.month < b.month ? -1 : 1) : a.bd < b.bd ? -1 : 1));
  for (const { c, bd, at } of out) {
    const k = `${bd.id}:${monthOf(at)}`;
    const row = months.get(k) ?? months.set(k, { bd, month: monthOf(at), volume: 0n, held: null }).get(k)!;
    const counted = countedOf(c, joins.get(keyOf(c)) ?? [], ownWallets(bd), i.prices, i.params);
    if (counted.held !== null) row.held ??= `${keyOf(c)}: ${counted.held}`;
    row.volume += counted.usdMicros; // what could be valued: a lower bound while `held`
  }
  const sums = new Sums();
  const lines: CampaignLine[] = [];
  const waiting: string[] = [];
  for (const { c, bd, at } of out) {
    const row = months.get(`${bd.id}:${monthOf(at)}`)!;
    if (c.fee === null) waiting.push(keyOf(c));
    else if ("held" in c.fee) held.push({ bd: bd.id, what: keyOf(c), reason: c.fee.held });
    else {
      const referrer = bd.referredBy === null ? undefined : i.registry.bds.get(bd.referredBy);
      const referred =
        referrer !== undefined && at < bd.registeredAt + REFERRAL_SECONDS && (referrer.endedAt ?? Infinity) > at;
      const band = bandOf(row.volume);
      const s = campaignShares(c.fee.base, band.rate, referred);
      const [wallet, referrerWallet] = [walletAt(bd, at)!, referred ? walletAt(referrer!, at) : null];
      sums.add(wallet, "commission", s.commission);
      if (referrerWallet !== null) sums.add(referrerWallet, "referral", s.referral);
      lines.push({
        ...{ campaign: keyOf(c), bd: bd.id, month: row.month, finalized_slot: c.finalized!.slot },
        ...{ fee_base: c.fee.base.toString(), band: band.label, commission: s.commission.toString(), wallet },
        ...{
          referral: s.referral.toString(),
          referrer: referred ? referrer!.id : null,
          referrer_wallet: referrerWallet,
        },
      });
    }
  }
  const monthLines = [...months.values()].map((row): MonthLine => {
    const end = monthEnd(row.month);
    const closed = end <= i.asOf.chainTime;
    const fixed = closed && row.volume >= FIXED_PAY_THRESHOLD_USD_MICROS && (row.bd.endedAt ?? Infinity) >= end;
    if (fixed) sums.addUsdc(walletAt(row.bd, end - 1)!, FIXED_PAY_UNITS);
    if (row.held !== null) held.push({ bd: row.bd.id, what: row.month, reason: `the band may rise: ${row.held}` });
    return {
      ...{ bd: row.bd.id, month: row.month, volume_usd_micros: row.volume.toString() },
      ...{ band: `${bandOf(row.volume).label}${row.held === null ? "" : " (a lower bound)"}`, closed },
      ...{ fixed_pay_usdc: fixed ? FIXED_PAY_UNITS.toString() : "0", held: row.held },
    };
  });
  monthLines.sort((a, b) => (a.bd === b.bd ? (a.month < b.month ? -1 : 1) : a.bd < b.bd ? -1 : 1));
  return { file: earnedFileOf("bd", i.asOf, sums, BD_RULES), months: monthLines, campaigns: lines, pots, held, waiting };
}

/** The part of a statement's detail one BD may see: its months, its own campaigns' lines without its referrer's share
 *  or wallet (the second review), its holds, and only its own referrals' share of the BDs it referred (the campaign,
 *  its month and fee base, never their wallet or commission). */
export function forBd(s: BdStatement, id: string) {
  return {
    months: s.months.filter((m) => m.bd === id),
    campaigns: s.campaigns
      .filter((c) => c.bd === id)
      .map(({ referral: _r, referrer: _by, referrer_wallet: _w, ...own }) => own),
    referrals: s.campaigns
      .filter((c) => c.referrer === id)
      .map((c) => ({
        campaign: c.campaign,
        month: c.month,
        fee_base: c.fee_base,
        referral: c.referral,
        wallet: c.referrer_wallet,
      })),
    pots: s.pots.filter((p) => p.bd === id),
    held: s.held.filter((h) => h.bd === id),
  };
}
