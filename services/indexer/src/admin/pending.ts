/**
 * Purpose: Brot's revenue on the way (the admin panel, asked by Ronaldo on 2026-10-19): what `collect_fee` will move
 *          to the fee vault from every campaign not yet closed whose fee was not collected yet, worked out with the
 *          SDK's mirror of the program's settlement snapshot (`snapshot`, the P-2 split, the viability rule, the voids,
 *          the late entries) and, for a one-sided pot, each baker's one-sided fee. A campaign whose result is recorded
 *          (in review, contested, paying out) has one figure; an open one has two, if YES won now and if NO won now,
 *          and the totals add up the lesser and the greater of them. The ten with the most at stake, for the panel's list.
 *          A house campaign's creator share is Brot's, moved with the fee (Sprint 25, I12′).
 *          Since Sprint 46 (lane qs), a recorded void's class is the SDK's `campaignVoidClass` with P-1's byte as the
 *          opening copied it (void-class.ts): a Pyth failure under the byte returns the opening fee, so it is no
 *          revenue on the way (QUESTION-FORMATS-SPEC 1.0.2 section 7.10).
 * Version: 0.2.0 (Sprint 46: the void's class with P-1's byte; 0.1.1, Sprint 25: a house campaign's share)
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19); 25; 46
 *
 * "If it ended now": an open campaign can still take entries, and a void is left out of its range (it keeps the
 * opening fee on an outside cause and nothing on a house failure). The opening fee is Brot's at collection in every
 * case but a house-failure void, so a paid opening counts even with no entry.
 */
import { ADMIN_RANKING_SIZE, type AdminMetrics } from "@brot/sdk/schemas";
import { oneSidedFee, SettleMode, snapshot, type Cluster, type Verdict } from "@brot/sdk/read";

import type { Store } from "../db/store";
import { storedVoidClass, switchTimeline, type SwitchStep } from "../void-class";
import { lamportSum, many } from "./sql";

type Pending = AdminMetrics["pending"];
type Row = {
  address: string;
  opening: number;
  id: string;
  kind: string;
  status: string;
  outcome: string;
  void_reason: string | null;
  pool_yes: string;
  pool_no: string;
  prize_lamports: string;
  opening_fee_lamports: string;
  fee_bps: number;
  one_sided_fee_bps: number;
  creator_share_bps: number;
  creator_is_team: number;
  late_yes: string;
  late_no: string;
};

const LATE = (field: string) => `(SELECT ${lamportSum(`json_extract(l.data, '$.${field}')`)} FROM events l
  WHERE l.name = 'LateTallied' AND l.campaign = c.address AND l.opening = c.opening)`;

/** Every opening still holding money whose fee was not collected yet, with its late totals. */
const WAITING = `SELECT c.address, c.opening, c.id, c.kind, c.status, c.outcome, c.void_reason, c.pool_yes, c.pool_no,
    c.prize_lamports, c.opening_fee_lamports, c.fee_bps, c.one_sided_fee_bps, c.creator_share_bps, c.creator_is_team,
    ${LATE("lateYesAdded")} AS late_yes, ${LATE("lateNoAdded")} AS late_no
  FROM campaigns c WHERE c.closed = 0 AND c.currency != 'Usdc' AND NOT EXISTS (SELECT 1 FROM events f
    WHERE f.name = 'FeeCollected' AND f.campaign = c.address AND f.opening = c.opening)`;

/** Each baker's one-sided fee on its entries before the late ones; the pot's first baker pays none (Q3). */
function oneSidedFees(store: Store, c: Row): bigint {
  const bakers = many<{ total: string; late: string; first: number }>(
    store,
    `SELECT ${lamportSum("e.amount")} AS total, MAX(e.is_first) AS first,
       (SELECT ${lamportSum(`CAST(json_extract(l.data, '$.lateYesAdded') AS INTEGER)
         + CAST(json_extract(l.data, '$.lateNoAdded') AS INTEGER)`)} FROM events l
         WHERE l.name = 'LateTallied' AND l.campaign = e.campaign AND l.opening = e.opening
           AND json_extract(l.data, '$.baker') = e.baker) AS late
     FROM entries e WHERE e.campaign = $campaign AND e.opening = $opening GROUP BY e.baker`,
    { campaign: c.address, opening: c.opening },
  );
  return bakers.reduce(
    (sum, b) => sum + oneSidedFee(BigInt(b.total) - BigInt(b.late), c.one_sided_fee_bps, b.first === 1),
    0n,
  );
}

/** What Brot keeps from `c` on `verdict`: `collect_fee`'s amount (collect_fee/amount.rs). */
function brotPart(store: Store, c: Row, verdict: Verdict, late: boolean): bigint {
  const [lateYes, lateNo] = late ? [BigInt(c.late_yes), BigInt(c.late_no)] : [0n, 0n];
  // Since Sprint 25 every share is computed at the rate copied at opening (settlement/snapshot.rs).
  const snap = snapshot({
    verdict,
    ...{ yesTotal: BigInt(c.pool_yes) - lateYes, noTotal: BigInt(c.pool_no) - lateNo, lateYes, lateNo },
    ...{ prize: BigInt(c.prize_lamports), openingFee: BigInt(c.opening_fee_lamports) },
    ...{ feeBps: c.fee_bps, oneSidedFeeBps: c.one_sided_fee_bps, creatorShareBps: c.creator_share_bps },
    creatorIsTeam: false,
  });
  // A house campaign's share goes to the fee vault with the fee; a team key's paid opening stored a share of 0.
  const house = c.creator_is_team === 1 ? snap.creatorShare : 0n;
  return (snap.mode === SettleMode.OneSided ? snap.brotKeeps + oneSidedFees(store, c) : snap.brotKeeps) + house;
}

/** What a pass reads once: P-1's switch over time, and the build. */
type Pass = { timeline: readonly SwitchStep[]; cluster: Cluster };

/** The recorded result as the snapshot's verdict; null for an open campaign, or a void with no class. */
function recorded(store: Store, c: Row, pass: Pass): Verdict | null {
  if (c.outcome === "Yes" || c.outcome === "No") return { kind: c.outcome };
  if (c.outcome !== "Void") return null;
  const voidClass = storedVoidClass(store, pass.timeline, c, pass.cluster);
  return voidClass ? { kind: "Void", voidClass } : null;
}

/** Brot's part from `c` with a YES and with a NO: the same figure twice for a recorded result. */
function outcomes(store: Store, c: Row, pass: Pass): [bigint, bigint] {
  const verdict = recorded(store, c, pass);
  if (verdict !== null) {
    const part = brotPart(store, c, verdict, true);
    return [part, part];
  }
  if (c.outcome !== "Unresolved") return [0n, 0n];
  return [brotPart(store, c, { kind: "Yes" }, false), brotPart(store, c, { kind: "No" }, false)];
}

const most = (a: bigint, b: bigint) => (a > b ? a : b);

/** A campaign left out of the pending fees: a stored kind or reason no variant names, never a guessed class. */
export type PendingRefused = (campaign: string, error: string) => void;

const logRefused: PendingRefused = (campaign, error) =>
  console.error(JSON.stringify({ ts: new Date().toISOString(), event: "admin-pending-refused", campaign, error }));

export function pending(store: Store, cluster: Cluster = "devnet", refused: PendingRefused = logRefused): Pending {
  let [known, low, high, knownCount, openCount] = [0n, 0n, 0n, 0, 0];
  const rows: Pending["campaigns"] = [];
  const pass: Pass = { timeline: switchTimeline(store), cluster };
  for (const c of many<Row>(store, WAITING)) {
    let yes: bigint;
    let no: bigint;
    try {
      [yes, no] = outcomes(store, c, pass);
    } catch (error) {
      // A void class's hard error (an unknown name) is named, never swallowed (diff audit L-2); books the snapshot
      // refuses (a late total above its pool) would be a projection bug: left out too, not a 500.
      if (error instanceof RangeError) refused(c.address, error.message);
      continue;
    }
    const [lo, hi] = yes < no ? [yes, no] : [no, yes];
    if (hi === 0n) continue;
    const isRecorded = c.outcome !== "Unresolved";
    if (isRecorded) [known, knownCount] = [known + lo, knownCount + 1];
    else [low, high, openCount] = [low + lo, high + hi, openCount + 1];
    rows.push({
      ...{ address: c.address, opening: c.opening, id: c.id, status: c.status, recorded: isRecorded },
      ...{ pool_yes: c.pool_yes, pool_no: c.pool_no, if_yes: yes.toString(), if_no: no.toString() },
    });
  }
  const top = (r: Pending["campaigns"][number]) => most(BigInt(r.if_yes), BigInt(r.if_no));
  rows.sort((a, b) => (top(b) > top(a) ? 1 : top(b) < top(a) ? -1 : 0));
  return {
    recorded: known.toString(),
    recorded_campaigns: String(knownCount),
    open_low: low.toString(),
    open_high: high.toString(),
    open_campaigns: String(openCount),
    campaigns: rows.slice(0, ADMIN_RANKING_SIZE),
  };
}
