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
import { FORMAT_TEMPLATES as F } from "./templates";
import type { WordList } from "./templates";
import type { CatalogueRow, CatalogueStatus } from "./types";

const firstWords: WordList = {
  en: ["first", "gets there first", "before", "reaches", "rises first", "falls first", "touches"],
  pt: ["primeiro", "chega primeiro", "antes", "chega a", "sobe primeiro", "cai primeiro", "toca"],
};
const whenWords: WordList = {
  en: ["when", "which day", "which period", "starts", "passes", "graduates", "by a date"],
  pt: ["quando", "qual dia", "qual período", "começa", "passa", "gradua", "até uma data"],
};
const countWords: WordList = {
  en: ["how many", "count", "number of", "of these", "end higher", "end lower", "graduate"],
  pt: ["quantos", "contagem", "número de", "destes", "terminam mais caros", "terminam mais baratos", "graduam"],
};
const rankWords: WordList = {
  en: ["order", "ranking", "rank", "by change", "highest to lowest", "which is first"],
  pt: ["ordem", "ranking", "classificação", "pela variação", "do maior ao menor", "qual é o primeiro"],
};

/** One row; a house demonstration (`why` given) is in the catalogue and in no wallet's build. */
function row(
  n: number,
  status: CatalogueStatus,
  format: "F8" | "F9" | "F10" | "F11",
  reads: string[],
  unit: Unit | null,
  words: WordList,
  examples: WordList,
  why?: string,
): CatalogueRow {
  return {
    n,
    status,
    devnetBuildOpens: why === undefined,
    ...(why === undefined ? {} : { why }),
    kind: null,
    format,
    reads,
    unit,
    template: F[format],
    words,
    examples,
    manipulable: false,
    mover: null,
  };
}

const HOUSE =
  "a house demonstration on Brot's own DBC curves: the house opens it from its own tools, never a wallet from the site (spec 7.9)";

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
      "In which period does devnet pass slot 530,000,000: before 3 Dec, 3 to 5 Dec, 5 to 7 Dec, 7 to 9 Dec, or not by 9 Dec?",
      "In which period does the network pass slot 500,000,000: before 20 Jan 2027, 20 to 27 Jan, or not by 27 Jan?",
      "when the network passes slot N",
    ],
    pt: [
      "Em que período a devnet passa do slot 530.000.000: antes de 3/12, de 3 a 5/12, de 5 a 7/12, de 7 a 9/12, ou não até 9/12?",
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
        "On which day from Mon 23 Nov to Fri 27 Nov does the house curve graduate, or not by 27 Nov?",
        "which day a curve graduates",
      ],
      pt: [
        "Em que dia uma curva da casa se gradua",
        "Em que dia de seg 23/11 a sex 27/11 a curva da casa se gradua, ou não até 27/11?",
        "em que dia a curva gradua",
      ],
    },
    HOUSE,
  ),
  row(93, "D", "F9", ["VC"], Unit.UnixSeconds, whenWords, {
    en: [
      "Which day does devnet's epoch 1,124 start?",
      "Which day does epoch 1,124 start: 24 Dec, 25 Dec, 26 Dec, or later?",
      "which day an epoch starts",
    ],
    pt: [
      "Em que dia a época 1.124 da devnet começa?",
      "Em que dia a época 1.124 começa: 24/12, 25/12, 26/12 ou depois?",
      "em que dia uma época começa",
    ],
  }),
  row(
    95,
    "H",
    "F10",
    ["VDS", "R2"],
    Unit.Count,
    countWords,
    {
      en: [
        "How many of ten house curves graduate within a day",
        "How many of the ten house DBC curves graduate by Friday 27 Nov: 0, 1 to 2, 3 to 5 or 6 or more?",
        "how many curves graduate",
      ],
      pt: [
        "Quantas de dez curvas da casa se graduam em um dia",
        "Quantas das dez curvas DBC da casa se graduam até sexta 27/11: 0, 1 a 2, 3 a 5 ou 6 ou mais?",
        "quantas curvas se graduam",
      ],
    },
    HOUSE,
  ),
  row(97, "D", "F10", ["VP", "S2", "R2"], Unit.Count, countWords, {
    en: [
      "How many of BONK, WIF, PUMP, FARTCOIN and JUP end Friday 27 Nov higher than at the opening: 0 or 1, 2 or 3, or 4 or 5?",
      "How many of five tokens end lower than at the opening, by at least 5%: 0 or 1, 2 or 3, or 4 or 5?",
      "how many tokens end higher",
    ],
    pt: [
      "Quantos de BONK, WIF, PUMP, FARTCOIN e JUP terminam sexta 27/11 mais caros do que na abertura: 0 ou 1, 2 ou 3, ou 4 ou 5?",
      "Quantos de cinco tokens terminam mais baratos do que na abertura, por pelo menos 5%: 0 ou 1, 2 ou 3, ou 4 ou 5?",
      "quantos tokens terminam mais caros",
    ],
  }),
  row(98, "D", "F11", ["VP", "S2"], Unit.Bps, rankWords, {
    en: [
      "The order of SOL, ETH and BTC by their change from the opening to 31 Dec",
      "In which order do SOL, ETH and BTC finish by change to Friday 27 Nov: six orders?",
      "the order of three prices by change",
    ],
    pt: [
      "A ordem de SOL, ETH e BTC pela variação da abertura até 31/12",
      "Em que ordem SOL, ETH e BTC terminam pela variação até sexta 27/11: seis ordens?",
      "a ordem de três preços pela variação",
    ],
  }),
];
