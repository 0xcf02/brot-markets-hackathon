/**
 * Purpose: the catalogue's 24 blocked rows (class X, QUESTION-EXPANSION-INVENTORY.md sections 1 and 5): in scope, and
 *          kept as a record, but no build opens them: the founders excluded, removed or retired them, or their reader is
 *          refused. Each says why. The first English example is the census's question as written, the rest and every
 *          Portuguese one proposals [PROP].
 * Version: 0.1.0
 * Sprint:  44 (lane qw)
 */
import { ReaderKind, Unit } from "../../idl/generated/types";
import { laterRow } from "./rows-mainnet";
import type { CatalogueRow } from "./types";

const JITO = "excluded by Ronaldo, 2026-11-16 [FD]: Jito's Validator History, a validator posts its own figure";
const DRIFT = "blocked: reader 38 (Drift's state is open)";

export const BLOCKED_ROWS: readonly CatalogueRow[] = [
  laterRow(
    [25, "X", ReaderKind.CheckinMirror, "F1", ["K6"], Unit.Count, "count", false],
    "retired with the check-in mirror by Ronaldo, 2026-11-17 [FD]; kind 6 decodes and never opens",
    [
      "Will 60 people check in on the final day of IslandDAO V5?",
      "60 check-ins on the final day",
      "IslandDAO check-ins",
    ],
    ["60 pessoas fazem check-in no último dia do IslandDAO V5?", "60 check-ins no último dia", "check-ins IslandDAO"],
  ),
  laterRow(
    [29, "X", null, "F1", ["GooseFX GAMMA"], Unit.Lamports, "fees", false],
    "removed by Ronaldo, 2026-11-16 [FD]",
    ["Will a GooseFX GAMMA pool pay its partner N SOL by 31 Dec?", "GAMMA partner fees", "GAMMA pays N SOL"],
    ["Uma pool GAMMA da GooseFX paga N SOL ao seu parceiro até 31/12?", "taxas do parceiro GAMMA", "GAMMA paga N SOL"],
  ),
  laterRow(
    [30, "X", null, "F1", ["Eternal", "S2"], Unit.TokenUnits, "fees", false],
    "excluded by Ronaldo, 2026-11-16 [FD]: its operator can force either answer, closed source",
    [
      "Will an Eternal order-book market collect N USDC in taker fees this week?",
      "Eternal taker fees",
      "Eternal N USDC",
    ],
    [
      "Um mercado de livro de ofertas da Eternal arrecada N USDC em taxas de taker?",
      "taxas de taker Eternal",
      "Eternal N USDC",
    ],
  ),
  laterRow(
    [36, "X", null, "F1", ["Trench"], Unit.Lamports, "fees", false],
    "excluded by Ronaldo, 2026-11-16 [FD]: every trade needs Trench's co-signature",
    ["Will a Trench token earn its creator N SOL by 31 Dec?", "Trench creator earnings", "Trench N SOL"],
    ["Um token da Trench rende N SOL ao seu criador até 31/12?", "ganhos do criador Trench", "Trench N SOL"],
  ),
  laterRow(
    [39, "X", null, "F1", ["Drift basket"], Unit.TokenUnits, "fees", false],
    DRIFT,
    ["Will Drift's perpetual markets together collect N USDC in December?", "Drift perps fees", "Drift N USDC"],
    ["Os mercados perpétuos da Drift juntos arrecadam N USDC em dezembro?", "taxas perps Drift", "Drift N USDC"],
  ),
  laterRow(
    [42, "X", null, "F1", ["Jito Validator History"], Unit.Lamports, "tips", false],
    JITO,
    [
      "Will Helius's validator earn at least 22 SOL in Jito tips in epoch 1095?",
      "Helius Jito tips 22 SOL",
      "validator tips",
    ],
    [
      "O validador da Helius ganha pelo menos 22 SOL em gorjetas Jito na época 1095?",
      "gorjetas Jito Helius 22 SOL",
      "gorjetas do validador",
    ],
  ),
  laterRow(
    [57, "X", null, "F3", ["Drift"], Unit.TokenUnits, "compare", false],
    DRIFT,
    ["Will Drift's SOL-PERP collect more fees than ETH-PERP in December?", "SOL-PERP vs ETH-PERP fees", "Drift duel"],
    [
      "O SOL-PERP da Drift arrecada mais taxas que o ETH-PERP em dezembro?",
      "taxas SOL-PERP contra ETH-PERP",
      "duelo Drift",
    ],
  ),
  laterRow(
    [58, "X", null, "F3", ["Kamino", "marginfi"], Unit.TokenUnits, "compare", false],
    "removed by Ronaldo, 2026-11-16 [FD]",
    ["Will Kamino's lending earn more fees than marginfi's in December?", "Kamino vs marginfi fees", "lending duel"],
    [
      "O empréstimo da Kamino rende mais taxas que o da marginfi em dezembro?",
      "taxas Kamino contra marginfi",
      "duelo de empréstimos",
    ],
  ),
  laterRow(
    [59, "X", null, "F3", ["Jito Validator History"], Unit.Lamports, "tips", false],
    JITO,
    ["Will Helius earn more Jito tips than CcaHc2… in epoch 1095?", "Helius vs CcaHc2 tips", "validator tips duel"],
    [
      "A Helius ganha mais gorjetas Jito que CcaHc2… na época 1095?",
      "gorjetas Helius contra CcaHc2",
      "duelo de gorjetas",
    ],
  ),
  laterRow(
    [64, "X", null, "F4", ["Jito Validator History"], Unit.Lamports, "tips", false],
    JITO,
    [
      "Which of Helius, CcaHc2…, 8GbwAS… and Jupiter's validator earns the most Jito tips in epoch 1095?",
      "most Jito tips in epoch 1095",
      "validator tips leader",
    ],
    [
      "Qual de Helius, CcaHc2…, 8GbwAS… e o validador da Jupiter ganha mais gorjetas Jito na época 1095?",
      "mais gorjetas Jito na época 1095",
      "líder de gorjetas",
    ],
  ),
  laterRow(
    [66, "X", null, "F4", ["Drift"], Unit.TokenUnits, "compare", false],
    DRIFT,
    [
      "Which Drift market collects the most fees this week: SOL-PERP, BTC-PERP or ETH-PERP?",
      "Drift market fees",
      "top Drift market",
    ],
    [
      "Qual mercado da Drift arrecada mais taxas: SOL-PERP, BTC-PERP ou ETH-PERP?",
      "taxas por mercado Drift",
      "maior mercado Drift",
    ],
  ),
  laterRow(
    [72, "X", null, "F5", ["Jito Validator History"], Unit.Lamports, "tips", false],
    JITO,
    [
      "Helius's Jito tips in epoch 1095: under 15, 15–20, 20–25 or over 25 SOL?",
      "Helius tips ranges",
      "tips in epoch 1095",
    ],
    [
      "Gorjetas Jito da Helius na época 1095: menos de 15, 15–20, 20–25 ou mais de 25 SOL?",
      "faixas de gorjetas Helius",
      "gorjetas na época 1095",
    ],
  ),
];
