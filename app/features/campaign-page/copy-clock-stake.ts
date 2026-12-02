/**
 * Purpose: the campaign page's words for kinds 9 (`clock`) and 10 (`stake-share`) (QUESTION-FORMATS-SPEC 1.0.2 sections
 *          3.2, 3.4 and 14), merged into ./copy.ts's tables: the kind's name, its rule in full and in one line, the
 *          proof's note on a stake share, and the two kinds' own lines on a `MissedWindow` void and on a NO met late.
 *          What a Clock question counts (slot or epoch) comes with the terms.
 * Version: 0.3.1 (Sprint 54: "below" for the barred "short"; 0.3.0, Sprint 47: kind 19's name, rules and void lines merged from @/features/cake/copy.ts; 0.2.0, Sprint
 *          46's fix round: the rules as the program resolves, red team M2, L2, L3, diff audit I-4; no cause named)
 * Sprint:  46 (lane qw); 47; 54
 *
 * [PROP] Every sentence here is this lane's proposal for the founders, written from the program's rules
 * (readers/clock_at_least.rs `try_resolve` and `epoch_crossing`, values/clock/crossing.rs `place` and `place_read`,
 * readers/stake_share.rs `try_resolve`, all pinned in tests/sdk/rust-bodies-pinned-46.ts): a slot target is YES only on
 * a reading at or before the deadline, since a reading after it can place the crossing only by the slowest pace, 1 s a
 * slot, which real slots outrun; a reading that cannot place it voids, everything back [FD 2026-11-23, D2]; nobody
 * moves the Clock; delegations move a share. No sentence names a cause [FD 2026-11-24]. A page shows them only for a
 * campaign of the kind, which the program opens only while its switch is on (bits 9 and 10 are off on devnet). The
 * Clock sentence of section 14 is the SDK's `SITE_WORDS.clock`, verbatim (./manipulable-note.tsx).
 */
import { VoidReason } from "@brot/sdk/read";

import { CAKE_COPY, CAKE_VOID, cakeCondition, cakeRule, type CakeTerms } from "@/features/cake/copy";
import { counterConditions, counterRules, QUESTION_COUNTER_NAMES } from "./copy-question-kinds";
import { STATES, VOID_REASON } from "./copy-states";

/** What decides a rule's words: the kind, for the Clock what it counts, and since Sprint 47 kind 19's two answers. */
type Terms = { name: string; target: string; deadline: string; epoch: string; counts?: "slot" | "epoch" } & CakeTerms;

export const QUESTION_KIND_NAMES = {
  clock: "Clock",
  "stake-share": "Stake share",
  cake: CAKE_COPY.kind,
  ...QUESTION_COUNTER_NAMES,
} as const;

const PACE =
  "Nobody moves the Clock: the network's own pace decides when, and entries lock once the target is reached or once the program's bounds on that pace (200 ms to 1 s a slot) already decide the answer.";
const SHARE_EPOCH =
  "Entries close when that epoch starts, or earlier on the campaign's schedule. Delegations move the share until then. If epoch E has not started by the deadline, or its reading is missed, the campaign is voided and every entry is refunded.";

/** An epoch as the site writes every epoch ("epoch 1215"), whatever grouping the target's value text carries. */
const plain = (target: string) => target.replace(/,/g, "");

/** The two rules in full; neither ends with the unreadable-account line, since neither reads account bytes to resolve. */
export const questionRules = (a: Terms) => ({
  clock:
    a.counts === "epoch"
      ? `YES if epoch ${plain(a.target)} starts at or before ${a.deadline}, by the time the network records for its first slot. NO if it starts after it. A reading made in a later epoch that cannot show on which side of the deadline epoch ${plain(a.target)} started voids the campaign, and every entry is refunded. ${PACE}`
      : `YES if a reading at or before ${a.deadline} finds the network at slot ${a.target} or past it. NO if a reading after the deadline finds it below that slot. A reading after the deadline that finds the slot already reached gives NO only if it shows the slot was reached after the deadline; otherwise the campaign is voided and every entry is refunded. ${PACE}`,
  "stake-share": `YES if the vote account ${a.name} holds at least ${a.target} of the network's active stake in epoch ${a.epoch}, its own stake against the total as the network records both for that epoch. NO if less. ${SHARE_EPOCH.replace("epoch E", `epoch ${a.epoch}`)}`,
  // Sprint 47 [PROP]: kind 19, by its two answers' names (@/features/cake/copy.ts).
  cake: cakeRule(a),
  // Sprint 55 [PROP]: the house demonstrations of kinds 11 to 15, 17 and 18.
  ...counterRules(a),
});

/** The two rules in one line, without the deadline (./copy.ts adds it for the Clock). */
export const questionConditions = (a: Terms) => ({
  clock:
    a.counts === "epoch"
      ? `YES if epoch ${plain(a.target)} starts`
      : `YES if a reading finds the network at slot ${a.target} or past it`,
  "stake-share": `YES if the vote account ${a.name} holds at least ${a.target} of the stake in epoch ${a.epoch}`,
  cake: cakeCondition(a),
  ...counterConditions(a),
});

/** The proof's note on a stake share: both stakes are syscalls of the measured epoch. */
export const shareNote = (epoch: string) =>
  `The program reads both stakes, the vote account's and the network's total, in epoch ${epoch}; the re-check below shows them now.`;

/** The two kinds' `MissedWindow`, in place of the shared line (which names Brot's service): what happened, no cause. */
export const QUESTION_MISSED = {
  clock: "The program could not place the moment the target was reached on one side of the deadline.",
  "stake-share": "The measured epoch did not start by the deadline, or its reading was missed.",
} as const;

/** Kind 9's NO met late: the program showed the target was reached after the deadline (`Crossing::After`). */
export const CLOCK_MET_LATE = "The network reached the target after the deadline, so this counts as NO.";

/**
 * A void's public reason on a campaign of `kind`: the two kinds' own `MissedWindow`, kind 19's own lines (Sprint 47),
 * every other the shared table's.
 */
export const voidReasonOf = (kind: string, reason: VoidReason): string | null =>
  kind === "cake" && CAKE_VOID[reason] !== undefined
    ? CAKE_VOID[reason]!
    : reason === VoidReason.MissedWindow && (kind === "clock" || kind === "stake-share")
      ? QUESTION_MISSED[kind]
      : VOID_REASON[reason];

/** The line under a NO met late: kind 9's own, every other kind's the shared one. */
export const metLateOf = (kind: string): string => (kind === "clock" ? CLOCK_MET_LATE : STATES.metLate);
