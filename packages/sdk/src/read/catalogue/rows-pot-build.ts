/**
 * Purpose: what the catalogue's rows of F8 to F11 are built with (Sprint 51): the word lists of the four formats, the house
 *          demonstration's reason and `row`, which fills the fields every one of these rows shares (a pot names no kind, none is
 *          manipulable, none has a mover; a row given a `why` is a house demonstration that no wallet's build opens).
 * Version: 0.1.0
 * Sprint:  51 (lane qw; split from ./rows-pot-more.ts in the fix round)
 */
import type { Unit } from "../../idl/generated/types";
import { FORMAT_TEMPLATES as F } from "./templates";
import type { WordList } from "./templates";
import type { CatalogueRow, CatalogueStatus } from "./types";

export const firstWords: WordList = {
  en: ["first", "gets there first", "before", "reaches", "rises first", "falls first", "touches"],
  pt: ["primeiro", "chega primeiro", "antes", "chega a", "sobe primeiro", "cai primeiro", "toca"],
};
export const whenWords: WordList = {
  en: ["when", "which day", "which period", "starts", "passes", "graduates", "by a date"],
  pt: ["quando", "qual dia", "qual período", "começa", "passa", "gradua", "até uma data"],
};
export const countWords: WordList = {
  en: ["how many", "count", "number of", "of these", "end higher", "end lower", "graduate"],
  pt: ["quantos", "contagem", "número de", "destes", "terminam mais caros", "terminam mais baratos", "graduam"],
};
export const rankWords: WordList = {
  en: ["order", "ranking", "rank", "by change", "highest to lowest", "which is first"],
  pt: ["ordem", "ranking", "classificação", "pela variação", "do maior ao menor", "qual é o primeiro"],
};

/** One row; a house demonstration (`why` given) is in the catalogue and in no wallet's build. */
export function row(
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

export const HOUSE =
  "a house demonstration on Brot's own DBC curves: the house opens it from its own tools, never a wallet from the site (spec 7.9)";
