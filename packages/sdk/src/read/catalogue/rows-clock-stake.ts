/**
 * Purpose: the catalogue's rows on kinds 9 and 10 (QUESTION-EXPANSION-INVENTORY.md section 5.2, class D, "Build:
 *          reader"; QUESTION-FORMATS-SPEC 1.0.2 sections 3.3 and 6.1): 50, the Clock reaching a slot; 51, an epoch's
 *          start; 52, a validator's share of the stake, with the manipulable sentence by rule (delegations move it).
 *          The devnet build reads both kinds since Sprint 46, so they are built in; the config's `kinds_enabled` keeps
 *          them closed (`rowsOpenOnDevnet`) until each kind's switch is on.
 * Version: 0.1.0
 * Sprint:  46 (lane qw)
 *
 * The first English example is the inventory's devnet equivalent; the second the census's question
 * (knowledge-base/tecnologia/census-questions-real-examples.md), 52's restated from "pass" to "at least", since the
 * program counts the target itself as YES [PROP]; the third and every Portuguese one this lane's proposals [PROP].
 */
import { ReaderKind, Unit } from "../../idl/generated/types";
import { openRow } from "./rows-open";
import { KIND_TEMPLATES as T, WORDS as W } from "./templates";
import type { CatalogueRow } from "./types";

const K = ReaderKind;

export const CLOCK_STAKE_ROWS: readonly CatalogueRow[] = [
  openRow(
    50,
    "D",
    K.ClockAtLeast,
    ["F1", ["VC"], Unit.Slots, T.clockSlot, W.clock],
    [
      "Devnet reaches slot 530,000,000 before a date (523.03M now, 239 ms a slot)",
      "Will Solana reach slot 500,000,000 before 27 Jan 2027?",
      "the network reaches slot N",
    ],
    [
      "A devnet chega ao slot 530.000.000 antes de uma data (523,03 M agora, 239 ms por slot)",
      "A Solana chega ao slot 500.000.000 antes de 27/01/2027?",
      "a rede chega ao slot N",
    ],
  ),
  openRow(
    51,
    "D",
    K.ClockAtLeast,
    ["F1", ["VC"], Unit.Epochs, T.clockEpoch, W.clock],
    [
      "Devnet's epoch N starts before a date",
      "Will epoch 1,124 start before Christmas (25 Dec, 00:00 UTC)?",
      "epoch N starts by a date",
    ],
    [
      "A época N da devnet começa antes de uma data",
      "A época 1.124 começa antes do Natal (25/12, 00:00 UTC)?",
      "a época N começa até uma data",
    ],
  ),
  openRow(
    52,
    "D",
    K.StakeShareAtLeast,
    ["F1", ["VS"], Unit.Bps, T.stakeShare, W.share],
    [
      "Devnet validator 7AETLyAG… holds at least 3% of devnet's stake in epoch E (2.23% now; delegations move it)",
      "Will Helius hold at least 4% of all stake in epoch 1095?",
      "validator at least P% of the stake",
    ],
    [
      "O validador 7AETLyAG… da devnet tem pelo menos 3% do stake da devnet na época E (2,23% agora; delegações movem isso)",
      "A Helius tem pelo menos 4% de todo o stake na época 1095?",
      "validador com pelo menos P% do stake",
    ],
  ),
];
