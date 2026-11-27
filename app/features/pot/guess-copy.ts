/**
 * Purpose: the words of a typed guess's page (QUESTION-FORMATS-SPEC 1.0.6 sections 6.7 and 14; Sprint 52): the grid line, the note that guesses are
 *          public on-chain, a refusal for a value off the grid (never rounded for the baker), the wallet's one guess, what a guess's money
 *          can honestly be promised (where the value lands decides it: no figure, never a floor), the radius and the winners in plain words,
 *          the backstop. English only (FD 2026-11-24); **every sentence here is [PROP], for Ronaldo's approval, shown only while the guess
 *          format's bit is on** (./gate.ts). A notice is one short line and a tip. None of the words the brand bars.
 * Version: 0.1.0
 * Sprint:  52 (lane qw)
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
  oneEach: (text: string): Said => [`Your guess is ${text}.`, "You can add money to it, not change it."],
  off: (min: string, max: string, step: string): Said => [
    "That value is not on the grid.",
    `Try a step of ${step} from ${min} to ${max}.`,
  ],
  range: (min: string, max: string): Said => ["That value is out of range.", `Pick one from ${min} to ${max}.`],
  format: ["Enter a number, like 120.5.", "Use a dot for decimals."] as Said,
  /** What the money does: where the value lands decides it. */
  pays: [
    "A guess close to the value shares the pot.",
    "Earlier money counts more, and a guess outside the radius is paid nothing.",
  ] as Said,
  standing: (guesses: number, entered: string): string =>
    `${guesses} guess${guesses === 1 ? "" : "es"}, ${entered} entered so far`,
  measured: (text: string): string => `The value: ${text}`,
  counting: (done: number, all: number): Said => [
    "The value is in. The guesses are being counted.",
    `${done} of ${all} counted so far.`,
  ],
  recounting: (pass: number): Said => [
    "The guesses are being counted again.",
    `The first count did not settle who is closest: pass ${pass}.`,
  ],
  confirmed: (radius: string, from: string, to: string): Said => [
    "The closest guesses share, up to a tenth of the money entered.",
    `A guess wins if it is within ${radius} of the value: from ${from} to ${to}.`,
  ],
  winners: (n: number): string => `${n} winning guess${n === 1 ? "" : "es"}`,
  backstop: (date: string): string => `If the winners are not settled by ${date}, every entry comes back.`,
  pictureTitle: "Where the guesses lie",
  yours: "Your guess",
  value: "The value",
} as const;
