/**
 * Purpose: the catalogue's rows on the pot's four later formats, F8 to F11 (Sprint 51; QUESTION-EXPANSION-INVENTORY.md
 *          section 5.3 and QUESTION-FORMATS-SPEC 1.0.6 sections 6.8 to 6.11): the first to get there (85, 86, and the house
 *          demonstration 87), when (90 and 93 on the Clock, the house demonstration 91 on a DBC curve), how many (97, and the
 *          house demonstration 95) and the order (98). A pot names no kind (`kind` null): the config's `formats_enabled` bit of
 *          the format opens its rows (`potRowsOpen`), never `kinds_enabled`. `devnetBuildOpens` says what a WALLET can open on
 *          the devnet build once lane qp's program of Sprint 51 is in it: 85, 86, 90, 93, 97 and 98 (a price or the Clock), and
 *          not the three house demonstrations, which the house opens from its own tools on its own DBC curves (spec 7.9).
 * Version: 0.1.0
 * Sprint:  51 (lane qw)
 *
 * The first English example restates the inventory's or the census's own with section 14's measured period ("from the
 * opening to <date>", never "this week", Q-6) and never uses the words "race", "bet", "long" or "short" [PROP]; every other
 * example and every Portuguese one is this lane's proposal [PROP]. A demonstration never reaches a win surface (7.9).
 */
import { Unit } from "../../idl/generated/types";
import { POT_COUNT_ROWS } from "./rows-pot-count";
import { firstWords, HOUSE, row, whenWords } from "./rows-pot-build";
import type { CatalogueRow } from "./types";

export const POT_MORE_ROWS: readonly CatalogueRow[] = [
  row(85, "D", "F8", ["VP"], Unit.UsdPrice, firstWords, {
    en: [
      "Which gets there first: SOL at US$80 or BTC at US$70,000, by Friday 27 Nov, or neither?",
      "Which gets there first: ETH at US$4,000 or SOL at US$250?",
      "which price gets there first",
    ],
    pt: [
      "Qual chega primeiro: SOL a US$80 ou BTC a US$70.000, até sexta 27/11, ou nenhum?",
      "Qual chega primeiro: ETH a US$4.000 ou SOL a US$250?",
      "qual preço chega primeiro",
    ],
  }),
  row(86, "D", "F8", ["VP", "S2"], Unit.Bps, firstWords, {
    en: [
      "Who rises 15% first: BONK, WIF or FARTCOIN, by Friday 27 Nov, or none?",
      "Who falls 10% first: SOL, ETH or BTC?",
      "who rises first",
    ],
    pt: [
      "Quem sobe 15% primeiro: BONK, WIF ou FARTCOIN, até sexta 27/11, ou nenhum?",
      "Quem cai 10% primeiro: SOL, ETH ou BTC?",
      "quem sobe primeiro",
    ],
  }),
  row(
    87,
    "H",
    "F8",
    ["VDS"],
    null,
    firstWords,
    {
      en: [
        "Which of two house curves graduates first",
        "Which of the two house DBC curves graduates first by Friday 27 Nov, or neither?",
        "which curve graduates first",
      ],
      pt: [
        "Qual de duas curvas da casa se gradua primeiro",
        "Qual das duas curvas DBC da casa se gradua primeiro até sexta 27/11, ou nenhuma?",
        "qual curva se gradua primeiro",
      ],
    },
    HOUSE,
  ),
  row(90, "D", "F9", ["VC"], Unit.Slots, whenWords, {
    en: [
      "In which period does the network pass slot 530,000,000: before 3 Dec, 3 to 5 Dec, 5 to 7 Dec, 7 to 9 Dec, or not by 9 Dec?",
      "In which period does the network pass slot 500,000,000: before 20 Jan 2027, 20 to 27 Jan, or not by 27 Jan?",
      "when the network passes slot N",
    ],
    pt: [
      "Em que período a rede passa do slot 530.000.000: antes de 3/12, de 3 a 5/12, de 5 a 7/12, de 7 a 9/12, ou não até 9/12?",
      "Em que período a rede passa do slot 500.000.000: antes de 20/01/2027, de 20 a 27/01, ou não até 27/01?",
      "quando a rede passa do slot N",
    ],
  }),
  row(
    91,
    "H",
    "F9",
    ["VDS"],
    null,
    whenWords,
    {
      en: [
        "Which day a house curve graduates",
        "On which day between 23 Nov and 27 Nov does the house curve graduate, or not by 27 Nov?",
        "which day a curve graduates",
      ],
      pt: [
        "Em que dia uma curva da casa se gradua",
        "Em que dia entre 23/11 e 27/11 a curva da casa se gradua, ou não até 27/11?",
        "em que dia a curva gradua",
      ],
    },
    HOUSE,
  ),
  row(93, "D", "F9", ["VC"], Unit.UnixSeconds, whenWords, {
    en: [
      "Which day does epoch 1,124 start?",
      "Which day does epoch 1,124 start: 24 Dec, 25 Dec, 26 Dec, or later?",
      "which day an epoch starts",
    ],
    pt: [
      "Em que dia a época 1.124 começa?",
      "Em que dia a época 1.124 começa: 24/12, 25/12, 26/12 ou depois?",
      "em que dia uma época começa",
    ],
  }),
  ...POT_COUNT_ROWS,
];
