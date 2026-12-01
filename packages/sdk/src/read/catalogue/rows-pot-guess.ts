/**
 * Purpose: the catalogue's rows of the typed guess, F7 (Sprint 52, lane qw; QUESTION-FORMATS-SPEC 1.0.6 section 6.7): 79, a guess of SOL's closing
 *          price on a date on a grid (class D: a wallet opens it on devnet once the guess format's bit and the price source are on), and
 *          81, a house guess of a house DAMM v2 pool's LP fees over a measured period (class H), which the devnet build does not open: it
 *          waits for the client's counter subjects on a pool's fees (the program reads them since Sprint 54; the SDK's builders do not yet, so the guess opens on a Pyth price only through this client). The guess's winners are the nearest
 *          guesses sharing the pot, said by the site in plain words. No example says "this week": a measured period is dates.
 * Version: 0.1.1 (Sprint 54's fix round: row 81's reason names what it waits for now; 0.1.0)
 * Sprint:  52 (lane qw)
 */
import { Unit } from "../../idl/generated/types";
import { FORMAT_TEMPLATES as F } from "./templates";
import type { WordList } from "./templates";
import type { CatalogueRow } from "./types";

const guessWords: WordList = {
  en: ["guess", "closing value", "closest", "nearest", "predict the price", "by a date"],
  pt: ["adivinhe", "valor de fechamento", "mais perto", "mais próximo", "preveja o preço", "até uma data"],
};

export const POT_GUESS_ROWS: readonly CatalogueRow[] = [
  {
    n: 79,
    status: "D",
    devnetBuildOpens: true,
    kind: null,
    format: "F7",
    reads: ["VP"],
    unit: Unit.UsdPrice,
    template: F.F7,
    words: guessWords,
    examples: {
      en: [
        "Guess SOL's closing price on 31 Dec",
        "Guess SOL's closing value on Friday 27 Nov, in US dollars, on a grid of one dollar",
        "the closest guess to SOL's close",
      ],
      pt: [
        "Adivinhe o preço de fechamento do SOL em 31/12",
        "Adivinhe o valor de fechamento do SOL em sexta 27/11, em dólares, numa grade de um dólar",
        "o palpite mais perto do fechamento do SOL",
      ],
    },
    manipulable: false,
    mover: null,
  },
  {
    n: 81,
    status: "H",
    devnetBuildOpens: false,
    why: "a house demonstration waiting for the client's counter subjects: the program reads a pool's fees as a pot's subject since Sprint 54, the SDK's builders and summary do not name them yet, so the guess opens on a Pyth price only through this client",
    kind: null,
    format: "F7",
    reads: ["VDF", "S2"],
    unit: Unit.Lamports,
    template: F.F7,
    words: guessWords,
    examples: {
      en: [
        "Guess a house DAMM v2 pool's LP fees from the opening to 31 Dec",
        "Guess the LP fees a house DAMM v2 pool collects from the opening (date, time) to 31 Dec",
        "the closest guess to a house pool's fees",
      ],
      pt: [
        "Adivinhe as taxas de LP de um pool DAMM v2 da casa da abertura até 31/12",
        "Adivinhe as taxas de LP que um pool DAMM v2 da casa recebe da abertura (data e hora) até 31/12",
        "o palpite mais perto das taxas de um pool da casa",
      ],
    },
    manipulable: false,
    mover: null,
  },
];
