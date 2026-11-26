/**
 * Purpose: the catalogue's rows on how many and the order, F10 and F11 (Sprint 51; QUESTION-EXPANSION-INVENTORY.md section 5.3 and
 *          QUESTION-FORMATS-SPEC 1.0.6 sections 6.10 and 6.11): 97, how many of five tokens end higher or lower (past M strictly:
 *          "by more than 5%", never "at least"), the house demonstration 95, how many of ten curves graduate, and 98, the order of
 *          three prices by their change. A wallet opens 97 and 98 on the devnet build; 95 is the house's (spec 7.9).
 * Version: 0.1.0
 * Sprint:  51 (lane qw; split from ./rows-pot-more.ts in the fix round)
 */
import { Unit } from "../../idl/generated/types";
import { countWords, HOUSE, rankWords, row } from "./rows-pot-build";
import type { CatalogueRow } from "./types";

export const POT_COUNT_ROWS: readonly CatalogueRow[] = [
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
      "How many of five tokens end lower than at the opening by more than 5%: 0 or 1, 2 or 3, or 4 or 5?",
      "how many tokens end higher",
    ],
    pt: [
      "Quantos de BONK, WIF, PUMP, FARTCOIN e JUP terminam sexta 27/11 mais caros do que na abertura: 0 ou 1, 2 ou 3, ou 4 ou 5?",
      "Quantos de cinco tokens terminam mais baratos do que na abertura por mais de 5%: 0 ou 1, 2 ou 3, ou 4 ou 5?",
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
