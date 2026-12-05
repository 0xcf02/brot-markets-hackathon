/**
 * Purpose: the catalogue's other ten mainnet-only rows (class M, QUESTION-EXPANSION-INVENTORY.md section 5.4): Brot's
 *          count of the ledger (R3, built switched off) on mainnet's protocols, 104 to 118. Every R3 question carries the
 *          manipulable warning by rule (section 3.2); 105, 106, 113, 114 and 118 by the founders' word too. Examples as
 *          in ./rows-mainnet.ts: the census's question, restated where the founders restated it or it names a calendar
 *          week; the rest proposals [PROP].
 * Version: 0.1.0
 * Sprint:  44 (lane qw)
 */
import { Unit } from "../../idl/generated/types";
import { laterRow } from "./rows-mainnet";
import type { CatalogueRow } from "./types";

const DRAFTS = "docs/technical/mainnet-reader-drafts";
const RESTATED = "restated as YES/NO with the manipulable warning [FD 2026-11-17]";

export const LEDGER_ROWS: readonly CatalogueRow[] = [
  laterRow(
    [104, "M", null, "F3", ["R3"], Unit.Lamports, "ledger", true],
    `draft: ${DRAFTS}/r3-fees-by-program.md`,
    [
      "Does pump.fun pay more network fees than Jupiter from the opening to day X?",
      "pump.fun vs Jupiter fees",
      "who pays more fees",
    ],
    [
      "O pump.fun paga mais taxas de rede que a Jupiter da abertura até o dia X?",
      "taxas pump.fun contra Jupiter",
      "quem paga mais taxas",
    ],
  ),
  laterRow(
    [105, "M", null, "F2", ["R3"], Unit.Bps, "ledger", true],
    `draft: ${DRAFTS}/r3-fees-by-program.md; ${RESTATED}`,
    [
      "Is pump.fun's share of all priority fees in epoch 1095 at least 20%?",
      "pump.fun priority fee share",
      "share above 20%",
    ],
    [
      "A fatia do pump.fun nas taxas de prioridade da época 1095 é de pelo menos 20%?",
      "fatia de taxas do pump.fun",
      "fatia acima de 20%",
    ],
  ),
  laterRow(
    [106, "M", null, "F2", ["R3"], Unit.Lamports, "ledger", true],
    `draft: ${DRAFTS}/r3-fees-by-program.md; kept with the manipulable flag [FD]`,
    [
      "Do Jupiter's users pay more than N SOL in priority fees on Saturday?",
      "Jupiter priority fees N SOL",
      "fees above or below N",
    ],
    [
      "Os usuários da Jupiter pagam mais de N SOL em taxas de prioridade no sábado?",
      "taxas de prioridade Jupiter N SOL",
      "taxas acima ou abaixo de N",
    ],
  ),
  laterRow(
    [110, "M", null, "F3", ["R3"], Unit.Lamports, "ledger", true],
    `draft: ${DRAFTS}/r3-fees-by-program.md (the census's program map); ${RESTATED}`,
    ["Do DEXes pay more network fees than launchpads in December?", "DEX vs launchpad fees", "category fees duel"],
    [
      "As DEXes pagam mais taxas de rede que os launchpads em dezembro?",
      "taxas DEX contra launchpad",
      "duelo de categorias",
    ],
  ),
  laterRow(
    [113, "M", null, "F3", ["R3"], Unit.TokenUnits, "ledger", true],
    `draft: ${DRAFTS}/r3-dex-volume.md; ${RESTATED}`,
    [
      "Does Raydium trade more SOL volume than Meteora from the opening to day X?",
      "Raydium vs Meteora volume",
      "DEX volume duel",
    ],
    [
      "A Raydium negocia mais volume em SOL que a Meteora da abertura até o dia X?",
      "volume Raydium contra Meteora",
      "duelo de volume",
    ],
  ),
  laterRow(
    [114, "M", null, "F3", ["R3"], Unit.TokenUnits, "ledger", true],
    `draft: ${DRAFTS}/r3-dex-volume.md; ${RESTATED}`,
    [
      "Does Jupiter route more volume to Raydium than to Meteora from the opening to day X?",
      "Jupiter routes Raydium vs Meteora",
      "router volume duel",
    ],
    [
      "A Jupiter roteia mais volume para a Raydium que para a Meteora da abertura até o dia X?",
      "rotas Jupiter Raydium contra Meteora",
      "duelo de rotas",
    ],
  ),
  laterRow(
    [115, "M", null, "F3", ["R3"], Unit.Count, "count", true],
    `draft: ${DRAFTS}/r3-launches.md; ${RESTATED}`,
    [
      "Does pump.fun graduate more tokens than Meteora DBC from the opening to day X?",
      "pump.fun vs DBC graduations",
      "launchpad duel",
    ],
    [
      "O pump.fun gradua mais tokens que a Meteora DBC da abertura até o dia X?",
      "graduações pump.fun contra DBC",
      "duelo de launchpads",
    ],
  ),
  laterRow(
    [116, "M", null, "F1", ["R3"], Unit.Count, "count", true],
    `draft: ${DRAFTS}/r3-launches.md`,
    ["Does pump.fun launch more than 30,000 tokens on Saturday?", "pump.fun launches 30k", "launches on Saturday"],
    ["O pump.fun lança mais de 30.000 tokens no sábado?", "lançamentos pump.fun 30 mil", "lançamentos no sábado"],
  ),
  laterRow(
    [117, "M", null, "F1", ["R3"], Unit.Lamports, "ledger", true],
    `draft: ${DRAFTS}/r3-liquidations.md`,
    [
      "Does Kamino liquidate more than N SOL of loans from the opening to day X?",
      "Kamino liquidations N SOL",
      "liquidations above N",
    ],
    [
      "A Kamino liquida mais de N SOL em empréstimos da abertura até o dia X?",
      "liquidações Kamino N SOL",
      "liquidações acima de N",
    ],
  ),
  laterRow(
    [118, "M", null, "F3", ["R3"], Unit.TokenUnits, "ledger", true],
    `draft: ${DRAFTS}/r3-bridge-inflows.md; ${RESTATED}`,
    [
      "Does CCTP bring more USDC into Solana than Wormhole from the opening to day X?",
      "CCTP vs Wormhole inflows",
      "bridge duel",
    ],
    [
      "O CCTP traz mais USDC para a Solana que a Wormhole da abertura até o dia X?",
      "entradas CCTP contra Wormhole",
      "duelo de pontes",
    ],
  ),
];
