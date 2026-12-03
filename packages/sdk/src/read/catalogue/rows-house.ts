/**
 * Purpose: the catalogue's records of the house demonstrations of Sprints 53 and 54 that the client now reads (class H, hidden): 27, a house
 *          DAMM v2 pool's protocol fees (kind 11), and the eight questions of Sprint 54 (QUESTION-EXPANSION-INVENTORY.md section 5): 34, a
 *          pepper_curve token's graduation (kind 15), 40, a Kamino reserve's protocol fees (kind 16, which stays CLOSED [FD 2026-12-01]),
 *          41, a Kamino vault's performance fees (kind 17), 49, the hub's burned tokens (kind 18), and 61, 65, 70 and 78, the Kamino
 *          questions that wait for the Cake's and the pots' subjects on those sources (61 and 70 are built in the program, house only; the
 *          client's builders and summary are not). None opens from the site: every row says why.
 * Version: 0.1.1 (the train's fix round: 61 and 70 say what is true after the merge; 0.1.0)
 * Sprint:  54 (lane qw)
 *
 * Each English example is the inventory's own question as written, or a proposal [PROP] for the founders in the same words, except
 * where the inventory says "market" (40 and 65: Kamino's own word for its lending market, which no public sentence uses) and row 27,
 * whose inventory line (205) still says "earns its LPs N or more" and waits for the orchestrator to write D54-2 into it; the Portuguese
 * ones and every unit are proposals too. Question 27's sentence says "protocol fees" [FD 2026-12-01, D54-2]: the counter kind 11 reads is
 * the pool's protocol fees, which are a share of its fees, so "17 SOL in fees" would have asked for about five times more.
 */
import { ReaderKind, Unit } from "../../idl/generated/types";
import { laterRow } from "./rows-mainnet";
import type { CatalogueRow } from "./types";

const K = ReaderKind;
const DRAFT = "a house demonstration: its accounts are made by Brot first";
const KAMINO_VAULT_CAKE = `${DRAFT}; the Cake's and the pots' subjects on a Kamino vault's counters (source 11) are built in the program (house only, with an operator key named) and, since Sprint 55, in the client's builders and summary; no vault exists on the test network yet, so it waits for one`;
const RESERVE_CLOSED =
  "kind 16 (a Kamino reserve's fees) stays closed [FD 2026-12-01, D54-10]: its field falls when anyone redeems the fees, so a NO side could keep any target out of reach; drafted, not opened";

const ROWS: readonly CatalogueRow[] = [
  laterRow(
    [27, "H", K.DammV2FeesAtLeast, "F2", ["VDF", "S2"], Unit.Lamports, "fees", true],
    `${DRAFT}; opens as kind 11 with its target at the value read at the opening plus N, so joins lock at the crossing; behind its switches`,
    [
      "Does a house DAMM v2 pool earn 17 SOL or more in protocol fees from the opening to day X?",
      "A house pool's protocol fees, from the opening to day X: Above or Below 17 SOL?",
      "house pool protocol fees 17 SOL",
    ],
    [
      "A pool DAMM v2 da casa rende 17 SOL ou mais em taxas do protocolo da abertura até o dia X?",
      "As taxas do protocolo de uma pool da casa, da abertura até o dia X: acima ou abaixo de 17 SOL?",
      "taxas do protocolo da pool da casa 17 SOL",
    ],
  ),
  laterRow(
    [34, "H", K.PepperGraduated, "F1", ["VPC"], Unit.Lamports, "curve", true],
    `${DRAFT} (a pepper_curve curve); its graduation is stamped by Pepper's own keeper, which Brot does not run, so it waits for that key`,
    [
      "A pepper_curve token Brot launches graduates by Friday",
      "Will the pepper_curve token Brot launched graduate by Friday 4 Dec?",
      "pepper curve graduates by Friday",
    ],
    [
      "Um token pepper_curve que a Brot lança gradua até sexta",
      "O token pepper_curve que a Brot lançou gradua até sexta 4/12?",
      "curva pepper gradua até sexta",
    ],
  ),
  laterRow(
    [40, "H", K.KaminoReserveFeesAtLeast, "F1", ["VKL"], Unit.TokenUnits, "fees", false],
    RESERVE_CLOSED,
    [
      "A Kamino Lend reserve Brot makes earns N in protocol fees",
      "Will a house Kamino reserve collect 100 SOL in protocol fees by 31 Dec?",
      "house reserve protocol fees",
    ],
    [
      "Uma reserva Kamino Lend que a Brot cria rende N em taxas do protocolo",
      "Uma reserva Kamino da casa recebe 100 SOL em taxas do protocolo até 31/12?",
      "taxas do protocolo da reserva da casa",
    ],
  ),
  laterRow(
    [41, "H", K.KaminoVaultFeesAtLeast, "F1", ["VKV"], Unit.TokenUnits, "fees", false],
    `${DRAFT} (a Kamino vault, none exists on the test network); a vault with no performance fee cannot open`,
    [
      "A Kamino vault Brot makes earns N in performance fees",
      "Will a house Kamino vault charge 10 SOL in performance fees by 31 Dec?",
      "house vault performance fees",
    ],
    [
      "Um cofre Kamino que a Brot cria rende N em taxas de performance",
      "Um cofre Kamino da casa cobra 10 SOL em taxas de performance até 31/12?",
      "taxas de performance do cofre da casa",
    ],
  ),
  laterRow(
    [49, "H", K.HubBurnedAtLeast, "F1", ["VHB"], Unit.TokenUnits, "burn", false],
    `${DRAFT} (a hub buyback); the burn that moves its counter needs the hub's keeper, and a close of the account is a reset the reader cannot see`,
    [
      "A house buyback (hub) burns N tokens by D",
      "Will the house buyback burn 1 million tokens by 31 Dec?",
      "house buyback burns N tokens",
    ],
    [
      "Uma recompra da casa (hub) queima N tokens até D",
      "A recompra da casa queima 1 milhão de tokens até 31/12?",
      "recompra da casa queima N tokens",
    ],
  ),
  laterRow(
    [61, "H", K.CakeAnswer, "F3", ["VKV", "S2"], Unit.TokenUnits, "compare", false],
    KAMINO_VAULT_CAKE,
    [
      "House Kamino vault A earns more than vault B",
      "Does house Kamino vault A earn more in fees than vault B from the opening to day X?",
      "house vault A earns more than B",
    ],
    [
      "O cofre Kamino da casa A rende mais que o cofre B",
      "O cofre Kamino da casa A rende mais em taxas que o cofre B da abertura até o dia X?",
      "cofre da casa A rende mais que B",
    ],
  ),
  laterRow(
    [65, "H", null, "F4", ["VKL", "R2", "S2"], Unit.TokenUnits, "compare", false],
    `${RESERVE_CLOSED}; its pot would also need a pot's subjects on reserves`,
    [
      "Which of three house Kamino Lend reserves earns the most",
      "Which of three house Kamino reserves collects the most in protocol fees by day X?",
      "which house reserve earns most",
    ],
    [
      "Qual de três reservas Kamino Lend da casa rende mais",
      "Qual de três reservas Kamino da casa recebe mais em taxas do protocolo até o dia X?",
      "qual reserva da casa rende mais",
    ],
  ),
  laterRow(
    [70, "H", null, "F4", ["VKV", "R2", "S2"], Unit.TokenUnits, "compare", false],
    KAMINO_VAULT_CAKE,
    [
      "Which of five house Kamino vaults earns the most",
      "Which of five house Kamino vaults charges the most in performance fees by day X?",
      "which house vault earns most",
    ],
    [
      "Qual de cinco cofres Kamino da casa rende mais",
      "Qual de cinco cofres Kamino da casa cobra mais em taxas de performance até o dia X?",
      "qual cofre da casa rende mais",
    ],
  ),
  laterRow(
    [78, "H", null, "F5", ["VKL", "S2"], Unit.TokenUnits, "fees", false],
    `${RESERVE_CLOSED}; its pot would also need a pot's subjects on reserves`,
    [
      "A house Kamino reserve's fees in a month: four ranges",
      "Where do a house Kamino reserve's protocol fees land in a month: four ranges?",
      "house reserve fees in a month",
    ],
    [
      "As taxas de uma reserva Kamino da casa em um mês: quatro faixas",
      "Onde ficam as taxas do protocolo de uma reserva Kamino da casa em um mês: quatro faixas?",
      "taxas da reserva da casa em um mês",
    ],
  ),
];

/**
 * Rows 27 and 34 carry the manipulable flag since Sprint 55 (D3's option 1, a proposal): trading in a DAMM v2 pool moves its protocol fees and
 * buying the rest of a pepper_curve curve fills it, "anyone with money" as K5's and K7's sentences are. Rows 41 and 49 (a vault's and the hub's
 * counters) stay unflagged: only an operator moves them, and whose sentence it is stays with the founders.
 */
export const HOUSE_ROWS: readonly CatalogueRow[] = ROWS.map((row) =>
  row.manipulable ? { ...row, mover: "anyone-with-money" as const } : row,
);
