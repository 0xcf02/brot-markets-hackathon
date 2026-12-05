/**
 * Purpose: the rows of the question matrix (Sprint 56, lane qp, fix round), part six: the questions the program does not build (73, 88, 92
 *          and 96, QUESTION-FORMATS-SPEC 7.9), each with the reason it cannot run.
 * Version: 0.1.0
 * Sprint:  56 (lane qp, fix round)
 */
import type { Row } from "./matrix";

const NO_QF = "no: `question-formats` (refused by `mainnet` at compile time)";
const NOT_BUILT = "NOT RUN: not built in the program (QUESTION-FORMATS-SPEC 7.9); nothing to run";
const house = (
  q: string,
  name: string,
  on: string,
  source: string,
  bytes: string,
  note: string,
  reference: string,
): Row => ({
  ...{ q, name, on, source, bytes, note, reference, mainnet: NO_QF, part: "B" },
});

export const ROWS_F: Row[] = [
  house(
    "73",
    "ranges on a house pool's fees",
    "pot F5",
    "counters",
    "-",
    `${NOT_BUILT}: F5 on counters needs the counters read at every join`,
    "questions-counters-pots.test.ts",
  ),
  house(
    "88",
    "a house race between two DAMM v2 pools' counters",
    "pot F8",
    "counters",
    "-",
    `${NOT_BUILT}: F8 on counters needs the counters read at every join, to lock the pot at a crossing`,
    "-",
  ),
  house(
    "92",
    "how long a house DBC curve takes to graduate",
    "pot F9",
    "DBC graduation stamps",
    "-",
    `${NOT_BUILT}: a reader change of the stamp's interval`,
    "-",
  ),
  house(
    "96",
    "which house pool earns most, by a ten-pool race",
    "pot F10",
    "counters",
    "-",
    `${NOT_BUILT}: the ten-pool pot`,
    "-",
  ),
];
