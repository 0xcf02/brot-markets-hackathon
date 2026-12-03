/**
 * Purpose: what a baker reads of an R3 question, beyond the question itself (QUESTION-FORMATS-SPEC 1.0.8 sections 3.2, 8.3 and 14; Sprint 55,
 *          questions 107, 108, 112 and 121): one line saying WHAT Brot counts and that it counts it by a published rule anyone can run again,
 *          and one short tip saying what is left out. Every R3 question also carries the manipulable sentence, by rule, because anyone who
 *          spends money can move the number ("Anyone with money can move this number", ./words.ts). English and Portuguese, both proposals [PROP]
 *          for Ronaldo: none is shown anywhere yet.
 * Version: 0.1.0
 * Sprint:  55 (lane qw, Part B)
 *
 * The count is NOT "the network's whole burn": a failed transaction pays its fee and is left out, and so is a priority fee, so no sentence here
 * calls the number the whole burn, the total fees or everything the network paid. `tests/sdk/ledger-sentences.test.ts` holds each to that,
 * to the barred words of section 14, and to the rule's own statement (services/ledger-count/rules/*.json).
 */
import type { Words } from "./words";

export type LedgerSentence = { readonly line: Words; readonly tip: Words };

/** The four questions' sentences, by the census's number. */
export const LEDGER_SENTENCES = {
  107: {
    line: {
      en: "Brot counts each program's burned base fees by a published rule anyone can run again",
      pt: "A Brot conta as taxas-base queimadas de cada programa por uma regra publicada que qualquer pessoa pode rodar de novo",
    },
    tip: {
      en: "Only successful transactions count, each credited to the first program it calls that is not on a published list",
      pt: "Só contam transações bem-sucedidas, cada uma creditada ao primeiro programa que ela chama e que não está numa lista publicada",
    },
  },
  108: {
    line: {
      en: "Brot counts program A's lead in burned base fees by a published rule anyone can run again",
      pt: "A Brot conta a vantagem do programa A em taxas-base queimadas por uma regra publicada que qualquer pessoa pode rodar de novo",
    },
    tip: {
      en: "Only successful transactions count, each credited to the first program it calls that is not on a published list",
      pt: "Só contam transações bem-sucedidas, cada uma creditada ao primeiro programa que ela chama e que não está numa lista publicada",
    },
  },
  112: {
    line: {
      en: "Brot counts burned base fees by a published rule anyone can run again",
      pt: "A Brot conta as taxas-base queimadas por uma regra publicada que qualquer pessoa pode rodar de novo",
    },
    tip: {
      en: "Only successful transactions count: failed ones and priority fees are left out",
      pt: "Só contam transações bem-sucedidas: as que falharam e as taxas de prioridade ficam de fora",
    },
  },
  121: {
    line: {
      en: "Brot counts transactions by a published rule anyone can run again",
      pt: "A Brot conta transações por uma regra publicada que qualquer pessoa pode rodar de novo",
    },
    tip: {
      en: "Only successful transactions that are not simple votes count",
      pt: "Só contam transações bem-sucedidas que não são votos simples",
    },
  },
} as const satisfies Record<107 | 108 | 112 | 121, LedgerSentence>;

/** The sentence of the R3 question `n`, or `null` for any other. */
export const ledgerSentence = (n: number): LedgerSentence | null =>
  (LEDGER_SENTENCES as Readonly<Record<number, LedgerSentence>>)[n] ?? null;

/** The R3 rule slot's question, by the rule a Cake's subjects name (`LEDGER_RULE`: 0 burned_fees, 1 by program, 2 lead, 3 transactions). */
export const ledgerSentenceOfRule = (slot: number): LedgerSentence | null =>
  ledgerSentence(([112, 107, 108, 121] as const)[slot] ?? 0);
