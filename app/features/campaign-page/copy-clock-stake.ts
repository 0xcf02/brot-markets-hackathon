/**
 * Purpose: the campaign page's words for kinds 9 (`clock`) and 10 (`stake-share`) (QUESTION-FORMATS-SPEC 1.0.2 sections
 *          3.2, 3.4 and 14), merged into ./copy.ts's tables: the kind's name, its rule in full and in one line, and
 *          the proof's note on a stake share. What a Clock question counts (slot or epoch) comes with the terms.
 * Version: 0.1.0
 * Sprint:  46 (lane qw)
 *
 * [PROP] Every sentence here is this lane's proposal for the founders, written from the program's rules
 * (readers/clock_at_least.rs, readers/stake_share.rs): YES at the target itself and at the deadline's own second; a
 * Clock read that cannot place the crossing on one side of the deadline voids, everything back [FD 2026-11-23, D2];
 * nobody moves the Clock; delegations move a share. A page shows them only for a campaign of the kind, which the program
 * opens only while its switch is on (bits 9 and 10 are off on devnet). The Clock sentence of section 14 is the SDK's
 * `SITE_WORDS.clock`, verbatim (./manipulable-note.tsx).
 */

/** What decides a rule's words: the kind, and for the Clock what it counts. */
type Terms = { name: string; target: string; deadline: string; epoch: string; counts?: "slot" | "epoch" };

export const QUESTION_KIND_NAMES = { clock: "Clock", "stake-share": "Stake share" } as const;

const PACE =
  "Nobody moves the Clock: the network's own pace decides when, and entries lock once the target is reached or once the program's bounds on that pace (200 ms to 1 s a slot) already decide the answer.";
const PLACED =
  "If the program cannot tell on which side of the deadline the target was reached, because the reading that found it came too close to the deadline or too late after it, the campaign is voided and every entry is refunded.";
const SHARE_EPOCH =
  "Entries close when that epoch starts, or earlier on the campaign's schedule. Delegations move the share until then. If Brot's service misses its reading, the campaign is voided and every entry refunded.";

/** An epoch as the site writes every epoch ("epoch 1215"), whatever grouping the target's value text carries. */
const plain = (target: string) => target.replace(/,/g, "");

/** The two rules in full; neither ends with the unreadable-account line, since neither reads account bytes to resolve. */
export const questionRules = (a: Terms) => ({
  clock:
    a.counts === "epoch"
      ? `YES if epoch ${plain(a.target)} starts at or before ${a.deadline}, by the time the network records for its first slot. NO if the deadline passes first. ${PACE} ${PLACED}`
      : `YES if the network reaches slot ${a.target} at or before ${a.deadline}. NO if the deadline passes first. ${PACE} ${PLACED}`,
  "stake-share": `YES if the vote account ${a.name} holds at least ${a.target} of the network's active stake in epoch ${a.epoch}, its own stake against the total as the network records both for that epoch. NO if less. ${SHARE_EPOCH}`,
});

/** The two rules in one line, without the deadline (./copy.ts adds it for the Clock). */
export const questionConditions = (a: Terms) => ({
  clock: a.counts === "epoch" ? `YES if epoch ${plain(a.target)} starts` : `YES if the network reaches slot ${a.target}`,
  "stake-share": `YES if the vote account ${a.name} holds at least ${a.target} of the stake in epoch ${a.epoch}`,
});

/** The proof's note on a stake share: both stakes are syscalls of the measured epoch. */
export const shareNote = (epoch: string) =>
  `The program reads both stakes, the vote account's and the network's total, in epoch ${epoch}; the re-check below shows them now.`;
