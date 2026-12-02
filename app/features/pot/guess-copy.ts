/**
 * Purpose: the words of a typed guess's page (QUESTION-FORMATS-SPEC 1.0.6 sections 6.7 and 14; Sprint 52): the grid line, the note that guesses are
 *          public on-chain, a refusal for a value off the grid (never rounded for the baker), the wallet's one guess, what a guess's money
 *          can honestly be promised (where the value lands decides it: no figure, never a floor), the radius and the winners in plain words,
 *          the backstop. English only (FD 2026-11-24); **every sentence here is [PROP], for Ronaldo's approval, shown only while the guess
 *          format's bit is on** (./gate.ts). A notice is one short line and a tip. None of the words the brand bars.
 *          The rule tip `GUESS.pays` describes rule CN, which is not chosen (D11): it is provisional and not offered for approval.
 * Version: 0.3.0 (Sprint 53 fix round: two one-sided lines by what lay outside, the radius before the snapshot; 0.2.0 the one-sided line; 0.1.0)
 * Sprint:  52 (lane qw); 53
 */
import type { Said } from "./copy-open";

export const GUESS = {
  /** The join panel's head: a first guess, and an addition to the wallet's own. */
  place: "Place your guess",
  add: "Add to your guess",
  label: "Your guess",
  /** [line, tip] under the grid: what may be typed. */
  grid: (min: string, max: string, step: string): Said => [
    `Type a value from ${min} to ${max}, in steps of ${step}.`,
    "A value between two steps is not rounded for you: pick one on the grid.",
  ],
  /** Guesses are public on-chain, and the page says so. */
  publicNote: ["Guesses are public on-chain.", "Anyone can see each guess with the wallet that placed it."] as Said,
  oneEach: (text: string, money: string): Said => [
    `Your guess is ${text}.`,
    `You have ${money} on it. You can add money to it, not change it.`,
  ],
  /** The join's review step repeats the public note, and that a guess cannot be changed (privacy L4). */
  reviewNote: [
    "Your guess is public and permanent.",
    "Anyone can see it with your wallet, and it cannot be changed.",
  ] as Said,
  off: (min: string, max: string, step: string): Said => [
    "That value is not on the grid.",
    `Try a step of ${step} from ${min} to ${max}.`,
  ],
  range: (min: string, max: string): Said => ["That value is out of range.", `Pick one from ${min} to ${max}.`],
  format: ["Enter a number, like 120.5.", "Use a dot for decimals."] as Said,
  /** What the money does: where the value lands decides it. */
  /**
   * [PROP, Sprint 53, rule CN; PROVISIONAL, decisions D11 and D20: WITHDRAWN from the approval table until the band's rule is chosen; it
   * stays in code behind the format's bit] Who wins, counted in wallets: `min` is the stake that makes a wallet count (the pot's own minimum, said in its
   * unit), `null` for a pot that names none. Fewer than two such wallets and every wallet counts.
   */
  pays: (min: string | null): Said => [
    "The closest guesses win and share the pot.",
    min === null
      ? "Winners are the nearest guesses until they are a tenth of the wallets. Ties at the edge all win."
      : `Winners are the nearest guesses until they are a tenth of the wallets that staked ${min} or more (every wallet counts if fewer than two did). Ties at the edge all win.`,
  ],
  standing: (guesses: number, entered: string): string =>
    `${guesses} guess${guesses === 1 ? "" : "es"}, ${entered} entered so far`,
  /** [PROP, Sprint 53, red team L11] A closed pot's standing is in the past: "was entered", never "so far". */
  standingClosed: (guesses: number, entered: string): string =>
    `${guesses} guess${guesses === 1 ? "" : "es"}, ${entered} was entered`,
  measured: (text: string): string => `The value: ${text}`,
  counting: (done: number, all: number): Said => [
    "The value is in. The guesses are being counted.",
    `${done} of ${all} counted so far.`,
  ],
  recounting: (pass: number): Said => [
    "The guesses are being counted again.",
    `The first count did not settle who is closest: pass ${pass}.`,
  ],
  /** The value is in but the question is not final: no count can run yet, so nothing is "being counted". */
  waiting: ["The value is in.", "The guesses are counted once the result is final."] as Said,
  /** A complete count missed: the next one starts only when someone asks for it. */
  failed: (pass: number): Said => [
    "The last count did not settle who is closest.",
    `Another count is needed before anyone is paid (pass ${pass} missed).`,
  ],
  /** A resolved pot with no guess at all. */
  nobody: ["Nobody placed a guess.", "There is nothing to count and nothing to pay."] as Said,
  confirmed: (radius: string, from: string, to: string): Said => [
    "The closest guesses share the pot.",
    `A guess wins if it is within ${radius} of the value: from ${from} to ${to}.`,
  ],
  winners: (n: number): string => `${n} winning guess${n === 1 ? "" : "es"}`,
  /** A closed pot's winners, as the closest guesses (never an answer marked "Winner"). */
  closed: (n: number): string => `The closest guesses won: ${n}.`,
  /**
   * [PROP, Sprint 53, fix round D19] A guess pot that settled one-sided and was paid: when NOTHING lay outside the radius, every guess
   * was among the closest; "less any fee" because the first baker's entry (a one-wallet pot's only one) pays none. [PROP, Sprint 54, the
   * Sprint 53 delta red team's L2] "own money": an entry paid whole by a voucher returns nothing to the baker (the voucher's part goes to
   * the fee vault, I20), so "each entry came back" was false of it; its own money, none, did come back.
   */
  oneSided: "Every guess was among the closest, so each entry's own money came back, less any fee.",
  /** [PROP, Sprint 53, fix round D19] The same settlement when guesses lay OUTSIDE the radius (the money outside was too small to pay anyone). */
  nobodyPaid: "Nobody was paid as a winner: each entry's own money came back, less any fee.",
  /** [PROP, Sprint 53, fix round] The confirmed radius BEFORE the snapshot says who shares: the closest guesses are known, nothing more. */
  known: (radius: string, from: string, to: string): Said => [
    "The closest guesses are known.",
    `A guess is among them if it is within ${radius} of the value: from ${from} to ${to}.`,
  ],
  /** A listed card's line for a guess pot: what the closest guesses did, and what the money is. */
  card: { open: "The closest guesses win and share the pot.", paid: "The closest guesses won." },
  backstop: (date: string): string => `If the winners are not settled by ${date}, every entry comes back.`,
  pictureTitle: "Where the guesses lie",
  /** [PROP, Sprint 53, red team L11] The picture's label (for a screen reader): the pot's guesses, and how many of them are drawn when not all. */
  pictureLabel: (total: number, drawn: number, from: string, to: string): string =>
    `Where the guesses lie: ${total} guess${total === 1 ? "" : "es"} from ${from} to ${to}${drawn < total ? `, ${drawn} of them drawn` : ""}`,
  yours: "Your guess",
  value: "The value",
} as const;
