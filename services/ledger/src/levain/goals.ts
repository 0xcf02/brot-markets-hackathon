/**
 * Purpose: the Levain goals (V5-PROGRAM-SPEC 1.0 §5.2, §9.4; flows §3.11, §5.4; Sprint 32): for each creator holding
 *          Levain credits (an open `OpeningCredits` record, the indexer's `credits` table), its counted volume and its
 *          distinct counted wallets over its own campaigns opened since its first grant [PROP, W0-B's G12] and finalized
 *          as a Split (statements/joins.ts; its BDs' wallets left out from when each was the BD's and the BD linked to
 *          the creator, whichever is later, so a later link never shrinks a count); level 2 at US$60,000 and 100
 *          wallets, level 3 at US$250,000 and 350 wallets [FD]. Reaching a level above the record's prepares that
 *          level's package for the credits authority to apply with `credits_set`: the level's balances (10 Loaf, 5
 *          Batch, 1 Bakery; 15, 10, 5 [FD, D6]) replacing the old ones, as levels are not cumulative [FD], the record's
 *          own expiry and its revision as `expected_revision` (A-9). A level the valued volume already reaches is
 *          reached; one only an unvalued join could reach is held with the reason. Nothing is signed or sent here: the
 *          package is data, which `scripts/levain/goals.ts` writes for the credits authority, with the cluster's
 *          genesis hash it was computed on. Reads only, but for freezing values.
 *          Since Sprint 51 the creator's own pots count too (statements/pot-joins.ts), by the same rule.
 * Version: 0.3.0 (Sprint 51: the pots; 0.2.0, the second review: a BD's wallets from the later of its time and the link's; 0.1.0, lower bound)
 * Sprint:  32 (BD commissions, Levain goals and Crumbs); 51 (lane qs)
 */
import { ownWallets, type BdRegistry } from "../bd/registry";
import type { ValuationParams } from "../prices/valuation";
import type { Store } from "../store";
import { campaignsOf } from "../statements/campaigns";
import type { AsOf, IndexerFile } from "../statements/facts";
import { countedOf, joinsByOpening } from "../statements/joins";
import { countedPots } from "../statements/pot-joins";

const USD = 1_000_000n;
/** The goals and the packages they unlock [FD]; level 1's package is granted on joining the Levain. */
export const LEVELS = [
  { level: 2, usdMicros: 60_000n * USD, wallets: 100, loaf: 10, batch: 5, bakery: 1 },
  { level: 3, usdMicros: 250_000n * USD, wallets: 350, loaf: 15, batch: 10, bakery: 5 },
] as const;

export type Package = {
  creator: string;
  level: number;
  loaf: number;
  batch: number;
  bakery: number;
  expires_at: string;
  expected_revision: number;
  volume_usd_micros: string;
  wallets: number;
};
export type Progress = {
  creator: string;
  level: number;
  volume_usd_micros: string;
  wallets: number;
  reached: number | null;
  held: string | null;
};
export type Goals = { as_of_slot: string; genesis: string; packages: Package[]; progress: Progress[] };

type Credit = { creator: string; level: number; expires_at: number; revision: number; closed: number };

export function levainGoals(i: {
  indexer: IndexerFile;
  prices: Store;
  params: ValuationParams;
  asOf: AsOf;
  bds: BdRegistry;
}): Goals {
  const credits = i.indexer.db
    .query("SELECT creator, level, expires_at, revision, closed FROM credits ORDER BY creator")
    .all() as Credit[];
  const firstGrant = new Map(
    (
      i.indexer.db
        .query("SELECT subject, min(block_time) AS t FROM events WHERE name = 'CreditsSet' GROUP BY subject")
        .all() as { subject: string; t: number | null }[]
    ).map((r) => [r.subject, r.t]),
  );
  const [campaigns, joins] = [campaignsOf(i.indexer), joinsByOpening(i.indexer)];
  const packages: Package[] = [];
  const progress: Progress[] = [];
  for (const record of credits.filter((r) => r.closed === 0)) {
    const since = firstGrant.get(record.creator);
    // A BD's wallets leave the creator's count from when the wallet was the BD's and the BD linked to the creator,
    // whichever is later (the second review: a later link never shrinks what was counted before it).
    const exclude = new Map<string, number>();
    for (const l of i.bds.links.filter((l) => l.creator === record.creator))
      for (const [w, from] of ownWallets(i.bds.bds.get(l.bd)!)) {
        const at = Math.max(from, l.from);
        if (at < (exclude.get(w) ?? Infinity)) exclude.set(w, at);
      }
    let [volume, held] = [0n, null as string | null];
    const wallets = new Set<string>();
    if (since === undefined || since === null) held = "its first grant has no block time";
    else
      for (const c of campaigns) {
        if (c.creator !== record.creator || c.team || c.origin === "House") continue;
        if (c.openedAt === null || c.openedAt < since || c.finalized?.snapshot.mode !== "Split") continue;
        const counted = countedOf(c, joins.get(`${c.address}:${c.opening}`) ?? [], exclude, i.prices, i.params);
        if (counted.held !== null) held ??= `${c.address}:${c.opening}: ${counted.held}`;
        volume += counted.usdMicros;
        for (const w of counted.wallets) wallets.add(w);
      }
    // Sprint 51: the creator's own pots count by the same rule (statements/pot-joins.ts), demonstrations and refunds out.
    if (since !== undefined && since !== null)
      for (const p of countedPots(i.indexer, exclude, i.prices, i.params)) {
        if (p.creator !== record.creator || p.openedAt < since) continue;
        if (p.counted.held !== null) held ??= `${p.pot}:${p.opening}: ${p.counted.held}`;
        volume += p.counted.usdMicros;
        for (const w of p.counted.wallets) wallets.add(w);
      }
    const reached = [...LEVELS].reverse().find((l) => volume >= l.usdMicros && wallets.size >= l.wallets) ?? null;
    const above = LEVELS.some((l) => l.level > (reached?.level ?? 1) && l.level > record.level);
    const decided = held === null || !above;
    progress.push({
      ...{ creator: record.creator, level: record.level, volume_usd_micros: volume.toString() },
      ...{ wallets: wallets.size, reached: reached?.level ?? null, held: decided ? null : held },
    });
    if (reached !== null && reached.level > record.level)
      packages.push({
        ...{ creator: record.creator, level: reached.level, loaf: reached.loaf, batch: reached.batch },
        ...{ bakery: reached.bakery, expires_at: String(record.expires_at), expected_revision: record.revision },
        ...{ volume_usd_micros: volume.toString(), wallets: wallets.size },
      });
  }
  return { as_of_slot: i.asOf.slot.toString(), genesis: i.asOf.genesis, packages, progress };
}
