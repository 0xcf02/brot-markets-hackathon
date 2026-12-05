/**
 * Purpose: what each campaign opening's events say about its money (Sprint 32; V5-PROGRAM-SPEC 1.0 §5.16, §6, §9.4):
 *          who opened it (its creator, its origin, whether the team opened it: the indexer's team at the opening, P-3),
 *          when (the `CampaignOpened` block time), its finalize snapshot (`CampaignFinalized`: the mode, the early
 *          winning and losing totals, the late refunds, the fee and the creator share's part from it) with its block
 *          time, which decides the month a campaign counts in [PROP, LV-C2's recommendation: the month of its
 *          finalization, so no payment rests on a campaign a later void could change], and its **fee base**: the fee
 *          Brot kept on the main pot of a Split, `fee_total − from_fee` [PROP: Sprint 14's referral basis, the one
 *          fee-share rule built; a one-sided pot's 1%, the opening fee, the Turbo fee and a void give no base], checked
 *          against the `FeeCollected` that moved it (`amount − opening_fee_kept − house_share − turbo_fee`, the parts
 *          spec 1.0 §6 puts inside `amount`). A fee not collected yet is waiting; a fee that does not match is held with
 *          the reason, never paid on. An opening without a block time carries the known times around it (the second
 *          review). Reads the indexer's file only.
 *          Since Sprint 37's fix round a USDC opening's fee base is held (`USDC_HELD`): BD commissions count SOL only.
 *          Since Sprint 48, whether the opening is a kind 19 house demonstration (`houseDemo`, the indexer's cakes.ts),
 *          which no counted volume takes (statements/joins.ts; QUESTION-FORMATS-SPEC 1.0.4 section 7.9 rule 6).
 *          Since Sprint 54 a house opening of kind 9 to 18 is one too, by its origin (the indexer's demo-kinds.ts).
 * Version: 0.4.0 (Sprint 54: kinds 9 to 18; 0.3.1, Sprint 48's fix round: an unknown Cake on a house opening counts as a demonstration; 0.3.0,
 *          Sprint 48: `houseDemo`; 0.2.0, Sprint 37's fix round: USDC held; 0.1.0, the second review)
 * Sprint:  32 (BD commissions, Levain goals and Crumbs); 48 (lane qs); 54
 */
import { SettleMode, type DecodedEvent } from "@brot/sdk/read";

import { houseDemoOf, openedPlace } from "../../../indexer/src/cakes";
import { isDemoKind } from "../../../indexer/src/demo-kinds";
import { revive, STORED_EVENT, type StoredEvent } from "../../../indexer/src/codec";
import { timeBounds, type IndexerFile, type Untimed } from "./facts";

export type Snapshot = {
  mode: string;
  winningTotal: bigint;
  losingTotal: bigint;
  refundedLate: bigint;
  feeTotal: bigint;
  fromFee: bigint;
};
/** A Split's fee base and when it was collected; or why it is held, and when it was collected. */
export type FeeFact = { base: bigint; at: number | null } | { held: string; at: number | null };

export type Campaign = {
  address: string;
  opening: number;
  creator: string;
  origin: string;
  /** Opened by the team (a house opening, or a creator on the team at its opening): never a BD's or a goal's. */
  team: boolean;
  kind: string;
  openedAt: number | null;
  /** When the opening has no block time: the known times around it (facts.ts's `timeBounds`); null otherwise. */
  openedWithin: Untimed | null;
  finalized: { at: number | null; slot: number; snapshot: Snapshot } | null;
  /** A Split's fee base once `FeeCollected` landed; null before it, and for any other mode. */
  fee: FeeFact | null;
  cancelled: boolean;
  /** `Sol` or `Usdc` (Sprint 37's fix round): a USDC opening counts in no BD figure. */
  currency: string;
  /**
   * A kind 19 house demonstration (section 7.9, Sprint 48): in no counted volume and no seeders' rebate. A house kind
   * 19 opening whose Cake the file cannot tell about counts as one (the safe side; only the house opens one).
   */
  houseDemo: boolean;
};

type Row = {
  address: string;
  opening: number;
  creator: string;
  origin: string;
  creator_is_team: number;
  kind: string;
  cancelled: number;
  currency: string;
  metric_account: string;
};
/**
 * A USDC campaign's fee base is listed apart, held, and generates no commission until the founders set a USDC rule
 * [FD 2026-10-31, Ronaldo; to review with the partners]: its units are never added to a SOL base.
 */
export const USDC_HELD = "a USDC campaign: no commission until the founders set a USDC rule";

const key = (address: string, opening: number) => `${address}:${opening}`;

/** The fee base of a Split from its snapshot, checked against what `collect_fee` moved. */
function feeOf(s: Snapshot, collected: Extract<DecodedEvent, { name: "FeeCollected" }>): FeeFact {
  const base = s.feeTotal - s.fromFee;
  const d = collected.data;
  const moved = d.amount - d.openingFeeKept - d.houseShare - d.turboFee;
  const at = collected.blockTime === null ? null : Number(collected.blockTime);
  if (base < 0n || moved !== base)
    return { held: `FeeCollected moved ${moved} as the fee, the snapshot's fee less the share is ${base}`, at };
  return { base, at };
}

/**
 * Whether the opening is a kind 19 house demonstration (the indexer's cakes.ts), read only for kind 19. When the file
 * cannot tell (no `CakeCreated` found), a house opening counts as one and any other as none: a demonstration opens
 * only through the house path (`demo_off_house`), so the counted volume and the rebate stay on the safe side.
 */
function demoOf(indexer: IndexerFile, r: Row): boolean {
  // Sprint 54: a house opening of kind 9 to 18 is a demonstration by its origin alone (the indexer's demo-kinds.ts).
  if (isDemoKind(r.kind)) return r.origin === "House";
  if (r.kind !== "CakeAnswer") return false;
  const place = openedPlace(indexer, r.address, r.opening);
  return houseDemoOf(indexer, r.kind, r.metric_account, place, r.address) ?? r.origin === "House";
}

/** Every campaign opening the indexer holds, with its money facts, in (address, opening) order. */
export function campaignsOf(indexer: IndexerFile): Campaign[] {
  const rows = indexer.db
    .query(
      "SELECT address, opening, creator, origin, creator_is_team, kind, cancelled, currency, metric_account FROM campaigns",
    )
    .all() as Row[];
  const events = indexer.db
    .query(
      `SELECT campaign, opening, ${STORED_EVENT} FROM events
       WHERE name IN ('CampaignOpened', 'CampaignFinalized', 'FeeCollected') ORDER BY campaign, opening, seq`,
    )
    .all() as (StoredEvent & { campaign: string; opening: number })[];
  const of = new Map<string, DecodedEvent[]>();
  for (const e of events) {
    const k = key(e.campaign, e.opening);
    (of.get(k) ?? of.set(k, []).get(k)!).push(revive(e));
  }
  return rows
    .map((r): Campaign => {
      const list = of.get(key(r.address, r.opening)) ?? [];
      const opened = list.find((e) => e.name === "CampaignOpened");
      const fin = list.find((e) => e.name === "CampaignFinalized");
      const collected = list.find((e) => e.name === "FeeCollected");
      const snapshot =
        fin?.name === "CampaignFinalized"
          ? {
              mode: SettleMode[fin.data.settleMode] ?? "unknown",
              ...{ winningTotal: fin.data.winningTotal, losingTotal: fin.data.losingTotal },
              ...{ refundedLate: fin.data.refundedLate, feeTotal: fin.data.feeTotal, fromFee: fin.data.fromFee },
            }
          : null;
      const time = (t: bigint | null | undefined) => (t === null || t === undefined ? null : Number(t));
      return {
        ...{ address: r.address, opening: r.opening, creator: r.creator, origin: r.origin },
        ...{ team: r.creator_is_team === 1, kind: r.kind, openedAt: time(opened?.blockTime) },
        openedWithin: opened && opened.blockTime === null ? timeBounds(indexer, Number(opened.slot)) : null,
        finalized: snapshot && fin ? { at: time(fin.blockTime), slot: Number(fin.slot), snapshot } : null,
        fee:
          snapshot?.mode === "Split" && collected?.name === "FeeCollected"
            ? r.currency !== "Sol" // any currency but SOL, an unknown one included, is held (2026-11-11)
              ? { held: USDC_HELD, at: time(collected.blockTime) }
              : feeOf(snapshot, collected)
            : null,
        cancelled: r.cancelled === 1,
        currency: r.currency,
        houseDemo: demoOf(indexer, r),
      };
    })
    .sort((a, b) => (a.address < b.address ? -1 : a.address > b.address ? 1 : a.opening - b.opening));
}
