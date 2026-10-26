/**
 * Purpose: the randomized test's questions and cancels (Sprint 24, V5-PROGRAM-SPEC sections 5.9 and 5.10): the key and
 *          the marker of each opening, the `DuplicateQuestion` the model predicts while a marker lives, I19 checked
 *          after every operation, and `creator_cancel_campaign` drawn on open campaigns, by their creator or by a
 *          stranger, with its refusals and the valve slot it releases (I7′).
 * Version: 0.0.1
 * Sprint:  24 (core rules)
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

export type CancelOp = { k: "cancel"; c: number; stranger: boolean };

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

/** The signer of `c`: its creator among the harness's wallets, or a baker for a stranger's attempt. */
function signerOf(h: Harness, c: ModelCampaign, stranger: boolean): KeyPairSigner {
  if (stranger) return h.bakers[0];
  const all = [...h.creators, ...h.team];
  const found = all.find((s) => s.address === c.creator);
  if (!found) throw new Error(`no signer for ${c.label}'s creator`);
  return found;
}

/**
 * `creator_cancel_campaign` (section 5.10), in the program's order: the stored creator signs (`NotCreator`), the
 * campaign is `Open` with no entry and no sealed fee (`CancelAfterEntry`). Nothing moves; the campaign becomes a settled
 * Refund (`CreatorCancelled`: the prize goes back at `settle_prize`, Brot keeps the opening fee at `collect_fee`), and
 * a paid campaign's valve slot is released (I7′).
 */
export async function planCancel(h: Harness, op: CancelOp): Promise<Plan> {
  const c = h.camps[op.c];
  const canceller = signerOf(h, c, op.stranger);
  const error: BrotErrorName | undefined =
    canceller.address !== c.creator
      ? "NotCreator"
      : c.phase !== "Open" || c.joins.length > 0 || liveSealed(c).length > 0
        ? "CancelAfterEntry"
        : undefined;
  return {
    ixs: [await cancelCampaignIx(canceller, h.addrs[op.c].campaign)],
    error,
    deltas: new Map(),
    exit: op.c,
    events: ["CampaignCancelled"],
    apply: () => {
      c.outcome = "Void";
      c.voidReason = CREATOR_CANCELLED;
      takeSnapshot(c);
      c.seq += 1n;
    },
  };
}

/** A cancel of one open campaign, still taking entries most of the time, one time in five by a stranger. */
export function drawCancel(h: Harness, r: Rng, open: number[]): CancelOp | null {
  if (open.length === 0) return null;
  const fresh = open.filter((i) => h.camps[i].phase === "Open" && h.camps[i].joins.length === 0);
  const pool = fresh.length > 0 && r.next() < 0.8 ? fresh : open;
  return { k: "cancel", c: r.pick(pool), stranger: r.next() < 0.2 };
}
