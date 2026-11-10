/**
 * Purpose: a check-in campaign's lines on its page (the seventh kind, CheckinMirror, devnet only): the notice, shown
 *          unfolded, that the count is Brot's copy of a mainnet count, and the rule in one line, which names the day
 *          and counts down to that day's end ("… on Wed 11 Nov. The day ends in 2d 06h. Otherwise NO."), never "within",
 *          which would read as a total over the time left.
 * Version: 0.1.0
 * Sprint:  the IslandDAO check-in mirror (2026-11-09)
 */

type Terms = { name: string; target: string; deadline: string; day?: string };

export const CHECKIN_COPY = {
  title: "The count is Brot's copy.",
  text:
    "Tabi's events program records the check-ins on Solana mainnet, and a devnet program cannot read mainnet. Brot's " +
    "check-in mirror copies each day's count here every 30 seconds, with a digest anyone can check against mainnet.",
} as const;

/** What decides YES: the target, the event and the day. */
export const checkinCondition = (a: Terms) =>
  `YES if at least ${a.target} people check in at ${a.name} on ${a.day ?? "the campaign's day"}`;

/** The rule in one line once the day has ended, or without a countdown. */
export const checkinShort = (a: Terms) => `${checkinCondition(a)}, the day that ends ${a.deadline}. Otherwise NO.`;

/** The words around the countdown to the day's end. */
export const checkinAround = (a: Terms) => ({
  lead: `${checkinCondition(a)}. The day ends in`,
  tail: ". Otherwise NO.",
});
