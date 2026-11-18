/**
 * Purpose: the rest of the catalogue's blocked rows (class X, QUESTION-EXPANSION-INVENTORY.md sections 1 and 5), 74 to
 *          124, as ./rows-blocked.ts writes the first twelve: each with why no build opens it (the decision and where
 *          its reason is written), the census's question first, reworded to section 14's words where needed, the rest
 *          and every Portuguese one proposals [PROP].
 * Version: 0.1.0
 * Sprint:  44 (lane qw)
 */
import { Unit } from "../../idl/generated/types";
import { laterRow } from "./rows-mainnet";
import type { CatalogueRow } from "./types";

const JITO = "excluded: a founder decision, 2026-11-16 [FD] (the reason: inventory section 1, Validator History)";
const DRIFT = "blocked: reader 38 (Drift's state is open)";

export const MORE_BLOCKED_ROWS: readonly CatalogueRow[] = [
  laterRow(
    [74, "X", null, "F5", ["Drift"], Unit.TokenUnits, "fees", false],
    DRIFT,
    [
      "Liquidation fees on Drift's SOL-PERP until day X: under 1,000, 1,000–10,000 or over 10,000 USDC?",
      "Drift liquidation fees",
      "SOL-PERP liquidations",
    ],
    [
      "Taxas de liquidação no SOL-PERP da Drift: menos de 1.000, 1.000–10.000 ou mais de 10.000 USDC?",
      "taxas de liquidação Drift",
      "liquidações SOL-PERP",
    ],
  ),
  laterRow(
    [77, "X", null, "F5", ["USDC supply"], Unit.TokenUnits, "burn", false],
    "blocked: reader 48 is excluded (the reason: inventory section 5.3)",
    [
      "USDC's supply at epoch 1100: under 8.5B, 8.5–9B, 9–9.5B or over 9.5B?",
      "USDC supply ranges",
      "USDC supply at epoch 1100",
    ],
    [
      "O supply de USDC na época 1100: menos de 8,5 bi, 8,5–9 bi, 9–9,5 bi ou mais de 9,5 bi?",
      "faixas do supply de USDC",
      "supply de USDC na época 1100",
    ],
  ),
  laterRow(
    [80, "X", null, "F7", ["Jito Validator History"], Unit.Lamports, "tips", false],
    JITO,
    ["Guess Helius's Jito tips in epoch 1095", "guess Helius tips", "tips guess"],
    ["Adivinhe as gorjetas Jito da Helius na época 1095", "adivinhe as gorjetas da Helius", "palpite de gorjetas"],
  ),
  laterRow(
    [89, "X", null, "F8", ["Bags fee share"], Unit.Lamports, "fees", false],
    "removed: a founder decision, 2026-11-17 [FD] (inventory section 1); a privacy review before any question on a Bags creator's earnings opens",
    ["Which of two Bags creators reaches N SOL first?", "first Bags creator to N SOL", "first to N SOL"],
    ["Qual de dois criadores da Bags chega primeiro a N SOL?", "primeiro criador Bags a N SOL", "primeiro a N SOL"],
  ),
  laterRow(
    [99, "X", null, "F11", ["Jito Validator History"], Unit.Lamports, "tips", false],
    JITO,
    [
      "The order of Helius, CcaHc2…, 8GbwAS… and 51JBzS… by Jito tips in epoch 1095",
      "validators ranked by tips",
      "tips ranking",
    ],
    [
      "A ordem de Helius, CcaHc2…, 8GbwAS… e 51JBzS… por gorjetas Jito na época 1095",
      "validadores por gorjetas",
      "ranking de gorjetas",
    ],
  ),
  laterRow(
    [109, "X", null, "F4", ["R3"], Unit.Lamports, "tips", false],
    "excluded: a founder decision, 2026-11-16 [FD] (the reason: inventory section 1)",
    ["Which app's users send the most Jito tips until day X?", "Jito tips by app", "top app by tips"],
    [
      "Os usuários de qual app enviam mais gorjetas Jito até o dia X?",
      "gorjetas Jito por app",
      "app com mais gorjetas",
    ],
  ),
  laterRow(
    [111, "X", null, "F7", ["R3"], Unit.Lamports, "ledger", false],
    "removed: a founder decision, 2026-11-16 [FD]",
    ["Guess the network fees pump.fun pays in epoch 1095", "guess pump.fun fees", "network fees guess"],
    [
      "Adivinhe as taxas de rede que o pump.fun paga na época 1095",
      "adivinhe as taxas do pump.fun",
      "palpite de taxas",
    ],
  ),
  laterRow(
    [119, "X", null, "F1", ["R3"], Unit.Lamports, "tips", false],
    "excluded: a founder decision, 2026-11-16 [FD] (the reason: inventory section 1)",
    [
      "Do all validators together earn N SOL in Jito tips in epoch 1095?",
      "all Jito tips N SOL",
      "network tips in epoch 1095",
    ],
    [
      "Todos os validadores juntos ganham N SOL em gorjetas Jito na época 1095?",
      "todas as gorjetas Jito N SOL",
      "gorjetas da rede na época 1095",
    ],
  ),
  laterRow(
    [120, "X", null, "F5", ["Jito Validator History"], Unit.Bps, "count", false],
    "removed: a founder decision, 2026-11-16 [FD] (the reason: inventory section 1)",
    ["Firedancer's share of the stake at epoch 1100: four ranges", "Firedancer stake share", "client share ranges"],
    [
      "A fatia do Firedancer no stake na época 1100: quatro faixas",
      "fatia de stake do Firedancer",
      "faixas por cliente",
    ],
  ),
  laterRow(
    [122, "X", null, "F3", ["R3"], Unit.Milliseconds, "compare", false],
    "removed: a founder decision, 2026-11-17 [FD] (the reason: inventory section 1)",
    [
      "Which client produces the faster blocks in epoch 1095: Agave or Firedancer?",
      "Agave vs Firedancer blocks",
      "block time duel",
    ],
    [
      "Qual cliente produz os blocos mais rápidos na época 1095: Agave ou Firedancer?",
      "blocos Agave contra Firedancer",
      "duelo de tempo de bloco",
    ],
  ),
  laterRow(
    [123, "X", null, "F3", ["Drift", "Jupiter Perps"], Unit.TokenUnits, "compare", false],
    DRIFT,
    [
      "Which perpetual exchange collects more fees in December: Drift or Jupiter Perps?",
      "Drift vs Jupiter Perps fees",
      "perps duel",
    ],
    [
      "Qual exchange de perpétuos arrecada mais taxas em dezembro: Drift ou Jupiter Perps?",
      "taxas Drift contra Jupiter Perps",
      "duelo de perps",
    ],
  ),
  laterRow(
    [124, "X", null, "F4", ["prediction platforms"], Unit.TokenUnits, "fees", false],
    "blocked: the product call that excluded 46 (asking about another prediction platform)",
    [
      "Which prediction platform on Solana collects the most fees in December?",
      "prediction platform fees",
      "top prediction platform",
    ],
    [
      "Qual plataforma de previsão na Solana arrecada mais taxas em dezembro?",
      "taxas de plataformas de previsão",
      "maior plataforma de previsão",
    ],
  ),
];
