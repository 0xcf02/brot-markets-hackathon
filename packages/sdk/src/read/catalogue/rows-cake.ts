/**
 * Purpose: the catalogue's rows on kind 19, two answers on today's pot (QUESTION-EXPANSION-INVENTORY.md section 5.3,
 *          class D, "Build: format"; QUESTION-FORMATS-SPEC 1.0.3 sections 3.3, 6.3 and 14): 53, SOL against ETH by their
 *          change in % from the opening to a date; 54, BONK against WIF, not offered on devnet [FD 2026-11-24]; 55, two
 *          devnet stake pools' yield, with the manipulable sentence by rule (a donation to a pool's reserve moves it).
 *          The devnet build reads kind 19 since Sprint 47, so 53 and 55 are built in; the config's `kinds_enabled`
 *          keeps them closed (`rowsOpenOnDevnet`) until bit 19 is on. Sprint 48: 137, F2 on one devnet stake pool's SOL
 *          per token from epoch E0 to epoch E1, Above or Below a line in % (the inventory's row 137, not a census
 *          question; spec section 6.2's yield line), with the same manipulable sentence.
 * Version: 0.2.0 (Sprint 48: row 137, F2)
 * Sprint:  47 (lane qw); 48
 *
 * A two-answer question's opening is a Cake plus a kind 19 campaign; who can move its number is the Cake's source's,
 * not the kind's, so these rows carry their own manipulable flag (a price is not cheap; a pool's yield is, section
 * 3.2). The first English example restates the inventory's devnet equivalent with section 14's measured period, "from
 * the opening to <date>", never "this week" [PROP]; the second the census's question (54's restated from "this week"
 * to its days, for the same rule); the third and every Portuguese one this lane's proposals [PROP].
 */
import { ReaderKind, Unit } from "../../idl/generated/types";
import { FORMAT_TEMPLATES as F, WORDS as W } from "./templates";
import type { CatalogueRow, CatalogueStatus } from "./types";
import type { WordList } from "./templates";

const duelWords: WordList = {
  en: [...W.compare.en, "rises more", "change", "percent"],
  pt: [...W.compare.pt, "sobe mais", "variação", "porcentagem"],
};

function cakeRow(
  n: number,
  status: CatalogueStatus,
  reads: string[],
  unit: Unit,
  manipulable: boolean,
  examples: WordList,
  why?: string,
): CatalogueRow {
  return {
    n,
    status,
    devnetBuildOpens: why === undefined,
    kind: ReaderKind.CakeAnswer,
    format: "F3",
    reads,
    unit,
    template: F.F3,
    words: duelWords,
    examples,
    manipulable,
    mover: manipulable ? "anyone-with-money" : null,
    ...(why === undefined ? {} : { why }),
  };
}

export const CAKE_ROWS: readonly CatalogueRow[] = [
  cakeRow(53, "D", ["VP", "S2"], Unit.UsdPrice, false, {
    en: [
      "SOL rises more than ETH, in %, from the opening to a date",
      "Will SOL rise more than ETH, in %, from Monday 23 to Friday 27 Nov?",
      "SOL against ETH",
    ],
    pt: [
      "O SOL sobe mais que o ETH, em %, da abertura até uma data",
      "O SOL sobe mais que o ETH, em %, de segunda 23 a sexta 27/11?",
      "SOL contra ETH",
    ],
  }),
  cakeRow(
    54,
    "D",
    ["VP", "S2"],
    Unit.UsdPrice,
    false,
    {
      en: [
        "BONK rises more than WIF, in %, from the opening to a date",
        "Will BONK rise more than WIF, in %, from Monday to Friday?",
        "BONK against WIF",
      ],
      pt: [
        "O BONK sobe mais que o WIF, em %, da abertura até uma data",
        "O BONK sobe mais que o WIF, em %, de segunda a sexta?",
        "BONK contra WIF",
      ],
    },
    "not offered on devnet [FD 2026-11-24]: BONK's and WIF's prices are not among the feeds Brot can record there",
  ),
  cakeRow(55, "D", ["VSP", "S2"], Unit.LamportsPerToken, true, {
    en: [
      "Devnet's JitoSOL pool or azFVdHtA…: whose SOL per token rises more, in %, from one epoch to a later one",
      "JitoSOL or bSOL: whose SOL per token rises more, in %, from epoch 1098 to epoch 1100?",
      "stake pool A against B, by SOL per token",
    ],
    pt: [
      "A pool JitoSOL da devnet ou azFVdHtA…: o SOL por token de qual sobe mais, em %, de uma época a outra mais adiante",
      "JitoSOL ou bSOL: o SOL por token de qual sobe mais, em %, da época 1098 à época 1100?",
      "stake pool A contra B, pelo SOL por token",
    ],
  }),
  // Sprint 48: F2 on one pool's yield, its line in % of the change (section 6.2); a donation to the reserve moves it.
  {
    ...cakeRow(137, "D", ["VSP", "S2"], Unit.LamportsPerToken, true, {
      en: [
        "A devnet stake pool's SOL per token, from epoch E0 to epoch E1: Above or Below N%",
        "JitoSOL's SOL per token, from epoch 1098 to epoch 1100: Above or Below +0.05%?",
        "a stake pool's SOL per token against a line",
      ],
      pt: [
        "O SOL por token de uma stake pool da devnet, da época E0 à época E1: acima ou abaixo de N%",
        "O SOL por token da JitoSOL, da época 1098 à época 1100: acima ou abaixo de +0,05%?",
        "o SOL por token de uma stake pool contra uma linha",
      ],
    }),
    format: "F2",
    template: F.F2,
    words: {
      en: ["above", "below", "line", "stake", "pool", "SOL per token", "epoch", "change", "percent"],
      pt: ["acima", "abaixo", "linha", "stake", "pool", "SOL por token", "época", "variação", "porcentagem"],
    },
  },
];
