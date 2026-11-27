/**
 * Purpose: the seeders' weekly rebate statement (V5-PROGRAM-SPEC 1.0 §5.6, §9.4: "the seeders' 0.05% weekly rebate";
 *          D16, "0.05% of the volume back each week"; Sprint 32; Sprint 31's pipeline, program `seeder-rebate`): each
 *          seeder join (the SEEDER flag the program writes, §6.1) earns its wallet 0.05% of its amount, summed per
 *          wallet and campaign and rounded down to the lamport [FD rate; PROP rounding, Sprint 14's rule], once its
 *          campaign is finalized [PROP: only a final pot pays, as every statement]; a refunded seeder join earns none
 *          (a void or a cancel, which refunds the pot whole, and a late join) [PROP], a Split or a one-sided pot does.
 *          The volume is in lamports, so no price is read. An opening whose late joins disagree with its snapshot is
 *          held (statements/joins.ts). A seeder wallet's plain entries are not seeder joins and earn no rebate (they
 *          earn Crumbs as anyone's, decision B). Cumulative, paid weekly by the pipeline. Reads only.
 *          A USDC opening's seeder joins are held, never paid as lamports (RT-1, statements/usdc-held.ts).
 *          Since Sprint 48, a kind 19 house demonstration earns no rebate, as the counted volume counts none of it
 *          (statements/campaigns.ts's `houseDemo`) [FD 2026-11-24, Ronaldo: "1 opcao a, pode tirar"].
 *          Since Sprint 52 a finalized pot's on-time seeder joins earn the same rebate, a demonstration or a pot the indexer cannot
 *          tell is not one left out (statements/pot-seeded.ts); the lines name the pot's address and opening.
 * Version: 0.0.4 (Sprint 52: pots; 0.0.3, Sprint 48: no house demonstration; 0.0.2, USDC held; 0.0.1, Sprint 32)
 * Sprint:  32 (BD commissions, Levain goals and Crumbs); 48 (lane qs); 52
 */
import { partOf, type Rate } from "../bd/rules";
import type { EarnedFile } from "../payouts/earned";
import { campaignsOf } from "../statements/campaigns";
import { earnedFileOf, Sums } from "../statements/earned-file";
import type { AsOf, IndexerFile } from "../statements/facts";
import { earlyCheck, joinsByOpening } from "../statements/joins";
import { seededPots } from "../statements/pot-seeded";
import { USDC_NOT_LAMPORTS } from "../statements/usdc-held";

/** The seeders' rebate: 0.05% of each seeder join's amount [FD]. */
export const SEEDER_REBATE_RATE: Rate = { num: 5n, den: 10_000n };
export const SEEDER_RULES = "seeder-rebate/1";

export type RebateLine = { campaign: string; wallet: string; seeded: string; rebate: string; finalized_slot: number };
export type RebateStatement = { file: EarnedFile; lines: RebateLine[]; held: { what: string; reason: string }[] };

export function seederRebateStatement(i: { indexer: IndexerFile; asOf: AsOf }): RebateStatement {
  const joins = joinsByOpening(i.indexer);
  const sums = new Sums();
  const lines: RebateLine[] = [];
  const held: { what: string; reason: string }[] = [];
  for (const c of campaignsOf(i.indexer)) {
    const mode = c.finalized?.snapshot.mode;
    if (c.houseDemo || (mode !== "Split" && mode !== "OneSided")) continue; // a demonstration earns none [FD]
    const key = `${c.address}:${c.opening}`;
    const list = joins.get(key) ?? [];
    if (!list.some((j) => j.seeder)) continue;
    // RT-1: a USDC opening's seeded amounts are units, never paid as lamports (usdc-held.ts).
    const problem = c.currency === "Sol" ? earlyCheck(c, list) : USDC_NOT_LAMPORTS;
    if (problem !== null) {
      held.push({ what: key, reason: problem });
      continue;
    }
    const seeded = new Map<string, bigint>();
    for (const j of list) if (j.seeder && j.late === 0) seeded.set(j.baker, (seeded.get(j.baker) ?? 0n) + j.amount);
    for (const [wallet, amount] of [...seeded].sort(([a], [b]) => (a < b ? -1 : 1))) {
      const rebate = partOf(amount, SEEDER_REBATE_RATE);
      sums.add(wallet, "rebate", rebate);
      lines.push({
        ...{ campaign: key, wallet, seeded: amount.toString(), rebate: rebate.toString() },
        finalized_slot: c.finalized!.slot,
      });
    }
  }
  // Sprint 52: a finalized pot's on-time seeder joins earn the same rebate (a pot takes none today; see statements/pot-seeded.ts).
  for (const p of seededPots(i.indexer)) {
    const key = `${p.pot}:${p.opening}`;
    if (p.currency !== "Sol") {
      held.push({ what: key, reason: USDC_NOT_LAMPORTS });
      continue;
    }
    for (const [wallet, amount] of p.seeded) {
      const rebate = partOf(amount, SEEDER_REBATE_RATE);
      sums.add(wallet, "rebate", rebate);
      lines.push({ campaign: key, wallet, seeded: amount.toString(), rebate: rebate.toString(), finalized_slot: p.finalizedSlot });
    }
  }
  return { file: earnedFileOf("seeder-rebate", i.asOf, sums, SEEDER_RULES), lines, held };
}
