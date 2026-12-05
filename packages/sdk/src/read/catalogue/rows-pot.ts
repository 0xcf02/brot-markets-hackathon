/**
 * Purpose: the catalogue's rows on the pot's first two formats, F4 multiple choice and F5 ranges (Sprint 50;
 *          QUESTION-EXPANSION-INVENTORY.md section 5.3 and QUESTION-FORMATS-SPEC 1.0.5 sections 6.4 and 6.5): 63, which of
 *          four prices rises most by a date, and its twin "which falls most" (the same row's second example: the inventory
 *          gives the pair one number, the smallest change being the question's `order_desc`); 71, where SOL closes on a
 *          date, in five ranges; 76, a devnet epoch's average slot time, in four ranges; and the house demonstration 68,
 *          which of five house DBC curves graduates first. A pot is not a campaign: these rows name no kind (`kind` null), and
 *          what opens them is the config's `formats_enabled` bit of their format (`potRowsOpen`), never `kinds_enabled`.
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 *
 * The first English example restates the inventory's or the census's own with section 14's measured period, "by <date>",
 * never "this week" (Q-6) [PROP]; every other example and every Portuguese one is this lane's proposal [PROP]. 68 is a house
 * demonstration: only the house opens it, its Cake names its operators, and it never reaches a win surface (section 7.9).
 */
import { Unit } from "../../idl/generated/types";
import { FORMAT_TEMPLATES as F } from "./templates";
import type { WordList } from "./templates";
import type { CatalogueRow, CatalogueStatus } from "./types";

const choiceWords: WordList = {
  en: ["which", "rises most", "falls most", "prices", "choice", "answers"],
  pt: ["qual", "sobe mais", "cai mais", "preços", "escolha", "respostas"],
};
const rangeWords: WordList = {
  en: ["where", "closes", "ranges", "between", "below", "above"],
  pt: ["onde", "fecha", "faixas", "entre", "abaixo", "acima"],
};

function potRow(
  n: number,
  status: CatalogueStatus,
  format: "F4" | "F5",
  reads: string[],
  unit: Unit | null,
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
    template: format === "F4" ? F.F4 : F.F5,
    words: format === "F4" ? choiceWords : rangeWords,
    examples,
    manipulable: false,
    mover: null,
  };
}

export const POT_ROWS: readonly CatalogueRow[] = [
  potRow(63, "D", "F4", ["VP", "S2"], Unit.UsdPrice, {
    en: [
      "Which rises most by a date: SOL, ETH, BTC or JUP",
      "Which falls most by Friday 27 Nov: SOL, ETH, BTC or JUP? (the smallest change, which can be a rise)",
      "which price rises most",
    ],
    pt: [
      "Qual sobe mais até uma data: SOL, ETH, BTC ou JUP",
      "Qual cai mais até sexta 27/11: SOL, ETH, BTC ou JUP? (a menor variação, que pode ser uma alta)",
      "qual preço sobe mais",
    ],
  }),
  potRow(
    68,
    "H",
    "F4",
    ["VDS", "R2"],
    null,
    {
      en: [
        "Which of five house curves graduates first",
        "Which of the five house DBC curves graduates first by Friday 27 Nov, or none?",
        "which curve graduates first",
      ],
      pt: [
        "Qual de cinco curvas da casa se gradua primeiro",
        "Qual das cinco curvas DBC da casa se gradua primeiro até sexta 27/11, ou nenhuma?",
        "qual curva se gradua primeiro",
      ],
    },
    "the program's F4 opens on Pyth prices only (pair_open): the DBC subject of question 68 is not built yet",
  ),
  potRow(71, "D", "F5", ["VP"], Unit.UsdPrice, {
    en: [
      "Where SOL closes on 31 Dec: below US$60, 60 to 70, 70 to 80, 80 to 90 or US$90 or more",
      "Where does SOL close on Friday 27 Nov: five price ranges?",
      "which range SOL closes in",
    ],
    pt: [
      "Onde o SOL fecha em 31/12: abaixo de US$60, de 60 a 70, de 70 a 80, de 80 a 90 ou acima de 90",
      "Onde o SOL fecha em sexta 27/11: cinco faixas de preço?",
      "em que faixa o SOL fecha",
    ],
  }),
  potRow(76, "D", "F5", ["VC"], Unit.Milliseconds, {
    en: [
      "A network epoch's average slot time, in four ranges",
      "Where does epoch 1210's average slot time land: four ranges, in milliseconds?",
      "the network's slot time, by range",
    ],
    pt: [
      "O tempo médio de slot de uma época da rede, em quatro faixas",
      "Onde cai o tempo médio de slot da época 1210: quatro faixas, em milissegundos?",
      "o tempo de slot da rede, por faixa",
    ],
  }),
];
