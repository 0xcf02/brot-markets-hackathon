/**
 * Purpose: the catalogue's four R3 questions that run on the test network (class D, QUESTION-EXPANSION-INVENTORY.md section 5; Sprint 55): 107, one
 *          program collects more burned base fees than another; 108, a named program leads every other; 112, the burned base fees reach a line; 121,
 *          the successful non-vote transactions reach a line. Each is a YES/NO on a kind 19 Cake whose subjects are the ledger (source 13),
 *          counted by Brot by a published rule anyone can run again (services/ledger-count). HIDDEN: the program builds them (`ledger_post`,
 *          `LedgerRules`) and nothing switches them on, so none opens from the site: every row says why. Each carries the manipulable
 *          sentence by rule, and `./ledger-words.ts` the sentence a baker reads of what is counted.
 * Version: 0.1.0
 * Sprint:  55 (lane qw, Part B)
 *
 * The English examples restate the inventory's own questions (rows 107, 108, 112 and 121) in the words of what the rule counts (a base fee burned
 * by a successful transaction), never "the network's whole burn", never "devnet" and never "this week" (Q-6): proposals [PROP], as the Portuguese
 * ones and every unit are. The inventory marks the four class D; they stay out of `rowsOpenOnDevnet` because no build opens them.
 */
import { ReaderKind, Unit } from "../../idl/generated/types";
import { laterRow } from "./rows-mainnet";
import type { CatalogueRow } from "./types";

const K = ReaderKind;
const R3_OFF =
  "R3 is built and switched off (`ledger_post`, `LedgerRules`, Sprint 55): no poster is set and no format bit is on, so nothing opens it until the partners decide; its count is services/ledger-count's, read again by anyone";

/** The four rows' mover: anyone who spends money moves the number, by rule (section 3.2). */
const moved = (row: CatalogueRow): CatalogueRow => ({ ...row, mover: "anyone-with-money" });

export const LEDGER_DEVNET_ROWS: readonly CatalogueRow[] = [
  moved(
    laterRow(
      [107, "D", K.CakeAnswer, "F3", ["R3"], Unit.Lamports, "ledger", true],
      `${R3_OFF}; the question names two programs, one on each side, and a gap of burned base fees A must reach`,
      [
        "Do program A's successful transactions burn at least N SOL more in base fees than program B's, from the opening to day X?",
        "Program A against program B: more burned base fees by day X",
        "program A vs program B burned fees",
      ],
      [
        "As transações bem-sucedidas do programa A queimam pelo menos N SOL a mais em taxas-base que as do programa B, da abertura até o dia X?",
        "Programa A contra programa B: mais taxas-base queimadas até o dia X",
        "programa A contra programa B taxas queimadas",
      ],
    ),
  ),
  moved(
    laterRow(
      [108, "D", K.CakeAnswer, "F2", ["R3"], Unit.Lamports, "ledger", true],
      `${R3_OFF}; the question names one program at the opening, and its lead over the largest other program must reach a gap of at least one lamport`,
      [
        "Do program A's successful transactions burn more in base fees than any other program's, from the opening to day X?",
        "Does program A lead in burned base fees by day X?",
        "program A leads burned fees",
      ],
      [
        "As transações bem-sucedidas do programa A queimam mais em taxas-base que as de qualquer outro programa, da abertura até o dia X?",
        "O programa A lidera em taxas-base queimadas até o dia X?",
        "programa A lidera taxas queimadas",
      ],
    ),
  ),
  moved(
    laterRow(
      [112, "D", K.CakeAnswer, "F2", ["R3"], Unit.Lamports, "ledger", true],
      `${R3_OFF}; priority fees are never counted (spec 8.3) and failed transactions are left out`,
      [
        "Do successful transactions burn at least N SOL in base fees from the opening to day X?",
        "Burned base fees from the opening to day X: Above or Below N SOL?",
        "burned base fees N SOL",
      ],
      [
        "As transações bem-sucedidas queimam pelo menos N SOL em taxas-base da abertura até o dia X?",
        "Taxas-base queimadas da abertura até o dia X: acima ou abaixo de N SOL?",
        "taxas-base queimadas N SOL",
      ],
    ),
  ),
  moved(
    laterRow(
      [121, "D", K.CakeAnswer, "F2", ["R3"], Unit.Count, "ledger", true],
      `${R3_OFF}; the page also shows N as transactions per second; a simple vote is left out`,
      [
        "Does the network process at least N successful transactions that are not simple votes, from the opening to day X?",
        "Successful non-vote transactions from the opening to day X: Above or Below N?",
        "non-vote transactions N",
      ],
      [
        "A rede processa pelo menos N transações bem-sucedidas que não são votos simples, da abertura até o dia X?",
        "Transações bem-sucedidas sem votos da abertura até o dia X: acima ou abaixo de N?",
        "transações sem votos N",
      ],
    ),
  ),
];
