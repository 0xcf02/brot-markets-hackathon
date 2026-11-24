/**
 * Purpose: the words of the campaign states (Sprint 12; D-m vocabulary; English per L-01): closed and why, in review
 *          with the campaign's own review window, contested (L-04, answered "Contested"), paid (a split, a one-sided
 *          pot, a pot nobody entered), voided with its public reason (BR-45, `VoidReason`) and what returns to whoever opened
 *          (P-4), the connected wallet's payout, the creator's share and its reserve, and where to report a wrong result
 *          (L-13: #report-campaign on Brot's Discord since 2026-11-17, the official X account before). Brot's service
 *          sends the payouts after the review window (D3 of 2026-11-01: `KEEPER_SETTLE=on`); until it has, the screen
 *          says "Waiting for payout" and promises no time.
 *          Every rate is the campaign's own (`creatorShareBps`, `oneSidedFeeBps`), passed in (Sprint 34). Since Sprint 36
 *          (lane s36f1): a house campaign's share is said as Brot's, and a no-entry void's opening fee follows its cause.
 * Version: 0.3.5 (Sprint 46's fix round, FD 2026-11-24: the house-failure refund line, the team's house-failure void and
 *          a quiet pool name no cause; 0.3.4, Sprint 44's
 *          fix round: `ExponentChanged`, null until confirmed; 0.3.3, Sprint 44: from ./copy-questions.ts; 0.3.2,
 *          2026-11-17: reports go to #report-campaign on Discord; 0.3.1, Sprint 43: the pool-price kind's two reasons)
 * Sprint:  12 (site: my entries and campaign states); 34; 36; 43; 44; 46
 */
import { VoidReason } from "@brot/sdk/read";

import { pct } from "../entry/copy";
import { EXPONENT_CHANGED } from "./copy-questions";

/** A review window in words: whole hours as hours ("12 hours"), anything else in minutes, rounded up ("90 minutes"). */
export function reviewSpan(secs: number): string {
  if (secs % 3_600 === 0) return secs === 3_600 ? "1 hour" : `${secs / 3_600} hours`;
  const minutes = Math.ceil(secs / 60);
  return minutes === 1 ? "1 minute" : `${minutes} minutes`;
}

/**
 * L-13: where a wrong result is reported, and (report/copy.ts) where a campaign is reported: #report-campaign on Brot's
 * Discord, through one permanent invite that lands in it. Ronaldo (CTO) asked for it on 2026-11-17; it replaces the
 * founder's answer 5a of 2026-10-10 (and L-13's), which sent reports to x.com/brotmarkets as a direct message on X.
 * The invite is the bot's tracked link "Site · report campaign" (services/discord-bot/scripts/report-campaign/): anyone
 * reads the channel, and a newcomer posts once verified in #verify. A plain link: no Discord script, widget or API on
 * a campaign page (K-10).
 */
export const REPORT = {
  url: "https://discord.gg/MdbtVShjN7",
  text: "Think a result is wrong? Tell us on Discord:",
  link: "#report-campaign",
} as const;

/**
 * The public reason of each void (BR-45), and who records it; `null` for a reason whose sentence waits for the
 * founders (Sprint 44: the page then says "Voided" and the refund lines alone, nothing new).
 */
export const VOID_REASON: Record<VoidReason, string | null> = {
  [VoidReason.None]: "No reason recorded.",
  // [ORCH 2026-11-24, decision 30] What happens, with no cause named.
  [VoidReason.MissedWindow]: "The account was not read at the moment the program had to read it.",
  [VoidReason.UnreadableAccount]: "The account this campaign reads could no longer be read.",
  [VoidReason.StaleFeed]:
    "The price feed stopped updating before the deadline, so the result can't be proven either way. Every entry is refunded rather than the campaign resolving NO.",
  // [FD 2026-11-24, wording by the orchestrator] No cause named; the money rule is unchanged (a house failure).
  [VoidReason.TeamHouseFailure]: "The team recorded this void in review.",
  [VoidReason.TeamOutsideCause]: "The team recorded this void in review: the cause was outside Brot.",
  // V5 (Sprint 25): recorded only by the creator's cancel, which no campaign can reach yet.
  [VoidReason.CreatorCancelled]: "The creator cancelled this campaign before its first entry.",
  // Sprint 43: the pool-price reader's two silences, recorded by the program alone.
  // [FD 2026-11-24, wording by the orchestrator] No cause named; still a house failure.
  [VoidReason.PoolTooQuiet]:
    "The pool went longer than the campaign allows without a swap during the measured window, so its average could not be measured.",
  [VoidReason.PoolSwapsDisabled]:
    "The pool's swaps were switched off during the measured window, so its average could not be measured. The cause was outside Brot.",
  // Sprint 44 (QUESTION-FORMATS-SPEC section 3.4): only the devnet build's pots and kind 19 record it, a house failure.
  // Confirmed without naming a cause [FD 2026-11-24] (./copy-questions.ts, with its Portuguese), shown since.
  [VoidReason.ExponentChanged]: EXPONENT_CHANGED.confirmed ? EXPONENT_CHANGED.en : null,
};

export const WAITING = "Waiting for payout";

export const STATES = {
  closed: "Entries closed",
  closedOnTime: (at: string) => `Entries closed on schedule, at ${at}.`,
  closedKnowable: "The answer is already on-chain, so entries closed early.",
  closedEpoch: "The measured epoch has started, so entries are closed.",
  closedNext: (deadline: string) =>
    `The program records the result once the answer is on-chain, or once the deadline (${deadline}) has passed. Nobody chooses it.`,

  review: "In review",
  resultRead: (result: string) => `Result read: ${result}`,
  voidRead: "Result read: voided",
  valueRead: "Value read",
  target: "Target",
  accountRead: "Account read",
  metLate:
    "The program read the account after the deadline, and the target was met by then. YES counts only if it is read before the deadline, so this counts as NO.",
  endsAt: (at: string) => `Review ends ${at}`,
  left: (clock: string) => `${clock} left`,
  ended: "The review window has ended: the result can now be made final by anyone.",
  /** The campaign's own review window, recorded at its opening (`review_window_secs`). */
  reviewRule: (windowSecs: number) =>
    `For ${reviewSpan(windowSecs)} the team can confirm this result; nobody can change a YES into a NO, or a NO into a YES. After that the result is final, and Brot's service sends the payouts; anyone can send them too. No time is promised.`,

  contested: "Contested",
  contestedText: "Payout is paused while this result is checked again.",
  contestEnds: (at: string) => `The check is set to end ${at}.`,

  paid: (result: string) => `Result: ${result}`,
  /** `creatorShareBps` is the campaign's; 0 when no share is due (a campaign a team key opened before Sprint 25). */
  split: (result: string, creatorShareBps: number) =>
    `The bakers who entered ${result} share the pot, net of Brot's fee on the losing side${creatorShareBps > 0 ? ` and the creator's ${pct(creatorShareBps)}` : ""}.`,
  /** A house campaign: its share, recorded as `creatorShareBps` at the house rate, is Brot's (collect_fee). */
  splitHouse: (result: string, houseShareBps: number) =>
    `The bakers who entered ${result} share the pot, net of Brot's fee on the losing side${houseShareBps > 0 ? ` and Brot's house share of ${pct(houseShareBps)}` : ""}.`,
  oneSided: (oneSidedFeeBps: number) =>
    `Every entry is refunded: only one side had entries, or the losing side was too small to cover the fees. The first baker gets the whole entry back; every other entry gets back less ${pct(oneSidedFeeBps)}, rounded up to the lamport.`,
  feeKeptOneSided: "Brot keeps the opening fee.",
  prizeBack: "The prize goes back to whoever opened the campaign.",
  /** A campaign that ends with no entry (P1 §3.5 has no written rule): approved by the founder, 2026-10-10 (answer 1a). */
  empty: "Nobody entered this campaign, so there are no entries to pay.",
  /** Resolved YES or NO with nobody in it (a Refund with no void): Brot keeps the opening fee (founder answer 8). */
  emptyPaid:
    "The prize goes back to whoever opened it, and Brot keeps the opening fee, since the campaign was decided with nobody in it.",
  allPaid: "Every entry has been paid out.",
  waiting: `${WAITING}: the result is final and the amounts are fixed.`,

  void: "Voided",
  refunded:
    "Every entry gets its full amount back, with no fee. What a voucher paid goes back to Brot's fee vault, not to the baker.",
  /** [FD 2026-11-24] On every house-failure void, today's campaigns included: no cause named. */
  feeRefunded: "The opening fee goes back too.",
  feeKept: "Brot keeps the opening fee, because the cause was outside Brot.",
  /** A creator's cancel keeps the opening fee for Brot (spec §5.10); a no-entry void follows its cause (F-02). */
  feeKeptCancel: "Brot keeps the opening fee, because the creator cancelled.",
  teamNote: "The team's note",
  noteHash: (hash: string) => `Its SHA-256 is on-chain: ${hash}`,
} as const;

export const YOURS = {
  title: "Your entry",
  sides: (sides: string) => `You have ${sides} in this campaign.`,
  ifWins: (side: string, sol: string, unit = "SOL") => `If ${side} wins: est. ${sol} ${unit}`,
  estimateNote: "Estimates change until entries close and the result is final.",
  ifConfirmed: (sol: string, unit = "SOL") => `If this result stands: ${sol} ${unit}`,
  ifConfirmedEst: (sol: string, unit = "SOL") =>
    `If this result stands: est. ${sol} ${unit}, until every join is tallied (a join after a YES proof comes back whole).`,
  owed: (sol: string, unit = "SOL") => `${WAITING}: ${sol} ${unit}`,
  received: (sol: string, unit = "SOL") => `Received: ${sol} ${unit}`,
  lost: "Your side lost: nothing comes from the pot.",
  deposit: "The account deposit your entry opened comes back when it is settled.",
  unread: "Your entry was settled, but its amount could not be read now. Try again in a moment.",
} as const;

export const OPENER = {
  title: "Creator",
  share: (sol: string, unit = "SOL") => `Your creator share: ${sol} ${unit}`,
  sent: "Sent to your wallet.",
  /** The share's status after its amount, by `creatorShareStatus`. */
  status: { due: WAITING, reserved: "Kept in the vault for you", paid: "Sent to your wallet." } as Record<
    string,
    string
  >,
  reserved:
    "The program kept it in the campaign's vault: sending it to your empty wallet would have left the account below Solana's minimum balance. It can only ever go to this wallet.",
  reservedHow: (floor: string) =>
    `This wallet needs at least ${floor} SOL in it to receive it (it pays the network fee and must keep Solana's minimum balance); add a little more if your wallet adds a priority fee.`,
  atClose: (sol: string, unit = "SOL") => `Your creator share, ${sol} ${unit}, was sent with the campaign's close.`,
  prize: (sol: string, unit = "SOL") => `The prize returns to you: ${sol} ${unit}`,
  openingFee: (sol: string, unit = "SOL") => `The opening fee returns to you too: ${sol} ${unit}`,
} as const;

/** `hh:mm:ss` for a number of seconds (the review clock). */
export function clockText(seconds: bigint): string {
  const s = seconds > 0n ? seconds : 0n;
  const pad = (n: bigint) => n.toString().padStart(2, "0");
  return `${pad(s / 3_600n)}:${pad((s / 60n) % 60n)}:${pad(s % 60n)}`;
}

/** Lamports as SOL with every lamport kept and trailing zeros dropped: `495000000n` → `"0.495"`. */
export function exactSol(lamports: bigint): string {
  const whole = lamports / 1_000_000_000n;
  const frac = (lamports % 1_000_000_000n).toString().padStart(9, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : `${whole}`;
}
