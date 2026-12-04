/**
 * Purpose: the catalogue's records of the house demonstrations on pools, curves and counters that Sprints 53 and 54 built and Sprint 55
 *          writes down (class H, hidden): 26, 28, 31 and 35, the YES/NO questions of kinds 11, 13, 12 and 14 (a house DAMM v2 pool's protocol
 *          fees, a PancakeSwap pool's fees, a pool on Meteora's older AMM that locks LP, a house DBC curve that graduates within 24 hours), and
 *          the counter questions of the Cake's and the pots' subjects: 56 and 62 (kind 19, a duel of pools' fee counters), 67 (F4, which of four
 *          pools earns the most) and 100 (F11, the order of three pools). None opens from the site: every row says why.
 * Version: 0.1.0
 * Sprint:  55 (lane qw; the rows were carried from Sprint 53)
 *
 * Each English example restates the inventory's own question (QUESTION-EXPANSION-INVENTORY.md section 5) in dates, never "this week"
 * (Q-6): proposals [PROP] for Ronaldo, as the Portuguese ones and every unit are. 56, 62, 67 and 100 are class H: the house makes the pools
 * and names an operator key (spec 7.9), and every one carries the manipulable flag the program sets on a counter Cake. Their mover is
 * "anyone with money" where trading moves the counter (a swap pays its fee into it), and none where only the pool's own operator does.
 */
import { ReaderKind, Unit } from "../../idl/generated/types";
import { laterRow } from "./rows-mainnet";
import { FORMAT_TEMPLATES as F } from "./templates";
import type { WordList } from "./templates";
import type { CatalogueRow } from "./types";

const K = ReaderKind;
const DRAFT = "a house demonstration: its accounts are made by Brot first";
const COUNTERS =
  "a house demonstration on counters (the program reads a pool's fee counters as a Cake's subjects since Sprint 54, the client's builders and summary since Sprint 55): only the house opens it, with an operator key named; the site shows no page for it yet";

const choiceWords: WordList = {
  en: ["which", "earns most", "most fees", "pools", "choice", "answers"],
  pt: ["qual", "rende mais", "mais taxas", "pools", "escolha", "respostas"],
};
const rankWords: WordList = {
  en: ["order", "ranking", "by fees", "pools", "first", "last"],
  pt: ["ordem", "classificação", "por taxas", "pools", "primeiro", "último"],
};

const counterPot = (
  n: number,
  format: "F4" | "F11",
  words: WordList,
  en: string[],
  pt: string[],
  mover: CatalogueRow["mover"],
): CatalogueRow => ({
  n,
  status: "H",
  devnetBuildOpens: false,
  why: COUNTERS,
  kind: null,
  format,
  reads: format === "F4" ? ["VDF", "R2", "S2"] : ["VDF", "R2", "S2"],
  unit: Unit.TokenUnits,
  template: format === "F4" ? F.F4 : F.F11,
  words,
  examples: { en, pt },
  manipulable: true,
  mover,
});

const ROWS: readonly CatalogueRow[] = [
  laterRow(
    [26, "H", K.DammV2FeesAtLeast, "F1", ["VDF"], Unit.Lamports, "fees", true],
    `${DRAFT} (a DAMM v2 pool with SOL on its fee side); kind 11, read at its target from the opening`,
    [
      "A house DAMM v2 pool reaches N in protocol fees by a date",
      "Will a house DAMM v2 pool collect 17 SOL in protocol fees by 31 Dec?",
      "house pool protocol fees by a date",
    ],
    [
      "Uma pool DAMM v2 da casa chega a N em taxas do protocolo até uma data",
      "Uma pool DAMM v2 da casa recebe 17 SOL em taxas do protocolo até 31/12?",
      "taxas do protocolo da pool da casa até uma data",
    ],
  ),
  laterRow(
    [28, "H", K.ClmmFeesAtLeast, "F1", ["VCF"], Unit.Lamports, "fees", true],
    `${DRAFT} (a PancakeSwap, Raydium or Stabble pool with SOL on a side); kind 13, whose counter still has to move: the pool must trade`,
    [
      "A house PancakeSwap pool collects N in fees by a date",
      "Will a house PancakeSwap pool collect 5 SOL in fees by 31 Dec?",
      "house pool fees by a date",
    ],
    [
      "Uma pool PancakeSwap da casa recebe N em taxas até uma data",
      "Uma pool PancakeSwap da casa recebe 5 SOL em taxas até 31/12?",
      "taxas da pool da casa até uma data",
    ],
  ),
  laterRow(
    [31, "H", K.AmmLockedLpAtLeast, "F1", ["VAL"], Unit.TokenUnits, "lock", true],
    `${DRAFT} (a pool on Meteora's older AMM); kind 12, whose offset is proven but whose counter has no capture before and after a lock, so it waits`,
    [
      "A house pool on Meteora's older AMM locks N LP by a date",
      "Will a house pool on Meteora's older AMM lock 1 million LP by 31 Dec?",
      "house pool locks LP by a date",
    ],
    [
      "Uma pool da casa na AMM antiga da Meteora trava N LP até uma data",
      "Uma pool da casa na AMM antiga da Meteora trava 1 milhão de LP até 31/12?",
      "pool da casa trava LP até uma data",
    ],
  ),
  laterRow(
    [35, "H", K.DbcGraduatedWithin, "F1", ["VDS"], Unit.Lamports, "curve", true],
    `${DRAFT} (a DBC curve with a time-launched start); kind 14, whose deadline is the window's end to the second`,
    [
      "A house DBC curve graduates within 24 hours of its launch",
      "Will the house DBC curve launched today graduate within 24 hours?",
      "house curve graduates within 24 hours",
    ],
    [
      "Uma curva DBC da casa gradua em até 24 horas do lançamento",
      "A curva DBC da casa lançada hoje gradua em até 24 horas?",
      "curva da casa gradua em 24 horas",
    ],
  ),
  laterRow(
    [56, "H", K.CakeAnswer, "F3", ["VDF", "S2"], Unit.TokenUnits, "fees", true],
    COUNTERS,
    [
      "House DAMM v2 pool A earns more LP fees than pool B",
      "Does house DAMM v2 pool A earn more LP fees than pool B from the opening (date, time) to 31 Dec?",
      "pool A earns more fees than pool B",
    ],
    [
      "A pool DAMM v2 da casa A rende mais taxas de LP que a pool B",
      "A pool DAMM v2 da casa A rende mais taxas de LP que a pool B da abertura (data e hora) até 31/12?",
      "pool A rende mais taxas que a pool B",
    ],
  ),
  laterRow(
    [62, "H", K.CakeAnswer, "F3", ["VDF", "VCF", "R2", "S2"], Unit.TokenUnits, "fees", true],
    COUNTERS,
    [
      "Five house DAMM v2 pools earn more fees than five house pools of another kind",
      "Do five house DAMM v2 pools earn more fees, in one token, than five house CLMM pools from the opening (date, time) to 31 Dec?",
      "five DAMM v2 pools earn more than five CLMM pools",
    ],
    [
      "Cinco pools DAMM v2 da casa rendem mais taxas que cinco pools de outro tipo",
      "Cinco pools DAMM v2 da casa rendem mais taxas, num mesmo token, que cinco pools CLMM da abertura (data e hora) até 31/12?",
      "cinco pools DAMM v2 rendem mais que cinco CLMM",
    ],
  ),
  counterPot(
    67,
    "F4",
    choiceWords,
    [
      "Which of four house DAMM v2 pools earns the most fees",
      "Which of four house DAMM v2 pools earns the most fees from the opening (date, time) to 31 Dec, or none grew?",
      "which pool earns the most",
    ],
    [
      "Qual de quatro pools DAMM v2 da casa rende mais taxas",
      "Qual de quatro pools DAMM v2 da casa rende mais taxas da abertura (data e hora) até 31/12, ou nenhuma cresceu?",
      "qual pool rende mais",
    ],
    "anyone-with-money",
  ),
  counterPot(
    100,
    "F11",
    rankWords,
    [
      "The order of three house DAMM v2 pools by fees until day X",
      "In what order do three house DAMM v2 pools finish by fees earned from the opening (date, time) to 31 Dec?",
      "the order of three pools by fees",
    ],
    [
      "A ordem de três pools DAMM v2 da casa por taxas até o dia X",
      "Em que ordem três pools DAMM v2 da casa terminam por taxas recebidas da abertura (data e hora) até 31/12?",
      "a ordem de três pools por taxas",
    ],
    "anyone-with-money",
  ),
];

/** Every row here is moved by trading, locking or buying out (the founders' sentences for K2, K5 and K7: [FD 2026-11-24]): "anyone with money". */
export const HOUSE_POOL_ROWS: readonly CatalogueRow[] = ROWS.map((row) =>
  row.manipulable ? { ...row, mover: "anyone-with-money" as const } : row,
);
