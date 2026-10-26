/**
 * Purpose: the randomized test's questions and cancels (Sprint 24, V5-PROGRAM-SPEC sections 5.9 and 5.10): the key and
 *          the marker of each opening, the `DuplicateQuestion` the model predicts while a marker lives, I19 checked
 *          after every operation, and `creator_cancel_campaign` drawn on open campaigns, by their creator or by a
 *          stranger, with its refusals and the valve slot it releases (I7′). Since Sprint 25 a house campaign is the
 *          house's to cancel (its opener or a team key, `NotHouseOpener` otherwise) and a credit's is burned with it.
 * Version: 0.0.2 (Sprint 25: the house cancel, the credit burned)
 * Sprint:  24 (core rules); 25
 *
 * I19: at most one campaign per question key while its marker exists. Here: every campaign not yet closed has its
 * marker, owned by the program, naming that campaign and holding its key; a closed one's marker is gone; no two
 * campaigns not yet closed share a key; and the model's live keys are exactly theirs.
 */
import { type Address, type KeyPairSigner } from "@solana/kit";

import { bytesToHex } from "@brot/sdk/read";

import type { BrotErrorName } from "./errors";
import type { Harness, Plan, Rng } from "./invariant-harness";
import type { ModelCampaign } from "./invariant-model";
import { liveSealed } from "./invariant-sealed-model";
import { takeSnapshot } from "./invariant-window";
import { decode } from "./layouts";
import * as P from "./program";
import { cancelCampaignIx, questionKeyOf } from "./question";
import { QUESTION_MARKER } from "./structs-v5";

/** `CreatorCancelled`, appended after `TeamOutsideCause` (V5-PROGRAM-SPEC section 6.1). */
export const CREATOR_CANCELLED = 6;

/** `via`: who cancels a house campaign, 0 its opener's role, 1 and 2 a team key (Sprint 25). */
export type CancelOp = { k: "cancel"; c: number; stranger: boolean; via: number };

/** The key (hex) and the marker of the BTC/USD question the harness's openings ask. */
export async function questionOf(target: bigint, deadlineAt: bigint) {
  const q = { kind: 0, direction: 0, metric: P.BTC_USD_ACCOUNT, target, deadlineAt, epoch: 0n };
  const key = questionKeyOf(q);
  return { key: bytesToHex(key), marker: await P.questionPda(key) };
}

/** I19 after every operation (see the module note). */
export function checkQuestions(h: Harness) {
  const live = new Map<string, number>();
  h.camps.forEach((c, i) => {
    const marker = h.w.client.svm.getAccount(c.question as Address);
    if (c.closed) {
      if (marker.exists && marker.lamports > 0n) throw new Error(`I19: ${c.label}'s marker outlived its close`);
      return;
    }
    if (!marker.exists || marker.programAddress !== P.PROGRAM_ID) throw new Error(`I19: ${c.label} has no marker`);
    const stored = decode(QUESTION_MARKER, marker.data);
    if (stored.campaign !== h.addrs[i].campaign || bytesToHex(stored.key_hash as Uint8Array) !== c.questionKey)
      throw new Error(`I19: ${c.label}'s marker names another campaign or key`);
    if (live.has(c.questionKey as string)) throw new Error(`I19: ${c.label} shares its question with another`);
    live.set(c.questionKey as string, i);
  });
  if (live.size !== h.questions.size || [...live].some(([k, i]) => h.questions.get(k) !== i))
    throw new Error(`I19: the model's live questions ${h.questions.size}, the chain's ${live.size}`);
}

/** The signer of `c`'s cancel: its creator (a house campaign's, the house's role `via` names), or a baker. */
function signerOf(h: Harness, c: ModelCampaign, op: CancelOp): KeyPairSigner {
  if (op.stranger) return h.bakers[0];
  if (c.origin === "House") return op.via === 0 ? h.opener : h.team[op.via - 1];
  const found = [...h.creators, ...h.kols].find((s) => s.address === c.creator);
  if (!found) throw new Error(`no signer for ${c.label}'s creator`);
  return found;
}

/**
 * `creator_cancel_campaign` (section 5.10), in the program's order: the stored creator signs (`NotCreator`; for a
 * house campaign the house opener or a team key, `NotHouseOpener`), the campaign is `Open` with no entry and no sealed
 * fee (`CancelAfterEntry`). Nothing moves; the campaign becomes a settled Refund (`CreatorCancelled`: the prize goes
 * back at `settle_prize`, Brot keeps the opening fee at `collect_fee`), a paid or credit campaign's valve slot is
 * released (I7′), and a credit is not given back: the record stays as it was (I18, checked after every operation).
 */
export async function planCancel(h: Harness, op: CancelOp): Promise<Plan> {
  const c = h.camps[op.c];
  const canceller = signerOf(h, c, op);
  const house = [h.opener, ...h.team].some((s) => s.address === canceller.address);
  const error: BrotErrorName | undefined =
    c.origin === "House" && !house
      ? "NotHouseOpener"
      : c.origin !== "House" && canceller.address !== c.creator
        ? "NotCreator"
        : c.phase !== "Open" || c.joins.length > 0 || liveSealed(c).length > 0
          ? "CancelAfterEntry"
          : undefined;
  return {
    ixs: [await cancelCampaignIx(canceller, h.addrs[op.c].campaign)],
    error,
    deltas: new Map(),
    exit: op.c,
    label: c.origin === "Paid" ? undefined : `cancel-${c.origin.toLowerCase()}`,
    events: ["CampaignCancelled"],
    apply: () => {
      c.outcome = "Void";
      c.voidReason = CREATOR_CANCELLED;
      takeSnapshot(c);
      c.seq += 1n;
    },
  };
}

/**
 * A cancel of one open campaign, still taking entries most of the time. `u` is the draw's own roll within its band,
 * uniform, so the rare cases do not hang on the generator's next value: below 0.35 a fresh credit campaign when there
 * is one (its credit burned, I18, Sprint 25); from 0.7 a stranger, on a paid or credit campaign (`NotCreator`) and from
 * 0.8 on a house one, the house's to cancel (`NotHouseOpener`).
 */
export function drawCancel(h: Harness, r: Rng, open: number[], u: number): CancelOp | null {
  if (open.length === 0) return null;
  const fresh = open.filter((i) => h.camps[i].phase === "Open" && h.camps[i].joins.length === 0);
  const credit = fresh.filter((i) => h.camps[i].origin === "Credit");
  const stranger = u >= 0.7;
  const house = open.filter((i) => h.camps[i].origin === "House");
  const others = open.filter((i) => h.camps[i].origin !== "House");
  const pool =
    stranger && u >= 0.8 && house.length > 0
      ? house
      : stranger && others.length > 0
        ? others
        : credit.length > 0 && u < 0.35
          ? credit
          : fresh.length > 0 && r.next() < 0.8
            ? fresh
            : open;
  return { k: "cancel", c: r.pick(pool), stranger, via: r.int(0, h.team.length) };
}
