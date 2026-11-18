/**
 * Purpose: the catalogue's rows that do not open on devnet, and the helper their files build them with: here the
 *          first ten of the 20 mainnet-only rows (class M, QUESTION-EXPANSION-INVENTORY.md section 5): 15 to 17 (feeds
 *          on mainnet's list only), the Bags fee-share and perle_badge drafts, and the first R3 draft (the rest:
 *          ./rows-ledger.ts; class X: ./rows-blocked.ts). Not open: no client offers them. The first English example
 *          is the census's question as written (knowledge-base/tecnologia/census-questions-real-examples.md), or, where
 *          the founders restated it (a YES/NO with the warning, QD-113) or it names a calendar week (Q-6: "until day
 *          X", never "this week"), restated so; the rest, every Portuguese one and every unit are proposals [PROP].
 * Version: 0.1.0
 * Sprint:  44 (lane qw)
 */
import { ReaderKind, Unit } from "../../idl/generated/types";
import { FORMAT_TEMPLATES, KIND_TEMPLATES, WORDS } from "./templates";
import type { CatalogueRow, FormatCode, CatalogueStatus } from "./types";

type Meta = [
  number,
  CatalogueStatus,
  ReaderKind | null,
  FormatCode,
  string[],
  Unit | null,
  keyof typeof WORDS,
  boolean,
];

/** A row that does not open today: its template is its format's, or its kind's for a YES/NO on today's kinds. */
export function laterRow(meta: Meta, why: string, en: string[], pt: string[]): CatalogueRow {
  const [n, status, kind, format, reads, unit, words, manipulable] = meta;
  const template =
    kind === ReaderKind.PriceTouch
      ? KIND_TEMPLATES.priceTouch
      : FORMAT_TEMPLATES[format as keyof typeof FORMAT_TEMPLATES];
  if (template === undefined) throw new Error(`no template for ${format}`);
  const examples = { en, pt };
  return {
    n,
    status,
    devnetBuildOpens: false,
    kind,
    format,
    reads,
    unit,
    template,
    words: WORDS[words],
    examples,
    manipulable,
    mover: null,
    why,
  };
}

const K = ReaderKind;
const NO_DEVNET_FEED =
  "no sponsored account on devnet: mainnet's feed list only (inventory E1); no draft, the reader exists";
const BAGS =
  "draft: docs/technical/mainnet-reader-drafts/bags-fee-share.md; a privacy review before it opens (a question on a creator's earnings)";
const PERLE = "draft: docs/technical/mainnet-reader-drafts/perle-badge.md; kept with the manipulable flag [FD]";
const R3_FEES = "draft: docs/technical/mainnet-reader-drafts/r3-fees-by-program.md";

export const MAINNET_ROWS: readonly CatalogueRow[] = [
  laterRow(
    [15, "M", K.PriceTouch, "F1", ["K0"], Unit.UsdPrice, "price", false],
    NO_DEVNET_FEED,
    ["Will USDe lose its peg and touch $0.98 by 31 Dec?", "USDe depeg 0.98", "USDe below 0.98"],
    ["O USDe perde a paridade e toca US$0,98 até 31/12?", "USDe perde paridade 0,98", "USDe abaixo de 0,98"],
  ),
  laterRow(
    [16, "M", K.PriceTouch, "F1", ["K0"], Unit.UsdPrice, "price", false],
    NO_DEVNET_FEED,
    ["Will TRUMP touch $1.20 by 31 Dec?", "TRUMP 1.20", "TRUMP reaches 1.2"],
    ["O TRUMP toca US$1,20 até 31/12?", "TRUMP 1,20", "TRUMP chega a 1,2"],
  ),
  laterRow(
    [17, "M", K.PriceTouch, "F1", ["K0"], Unit.UsdPrice, "price", false],
    NO_DEVNET_FEED,
    ["Will HYPE touch $80 by 31 Dec?", "HYPE 80", "HYPE reaches 80"],
    ["O HYPE toca US$80 até 31/12?", "HYPE 80", "HYPE chega a 80"],
  ),
  laterRow(
    [37, "M", null, "F1", ["Bags fee share"], Unit.Lamports, "fees", false],
    BAGS,
    [
      "Will the creator of a Bags token earn N SOL in lifetime fees by 31 Dec?",
      "Bags creator fees N SOL",
      "Bags token earns N SOL",
    ],
    [
      "O criador de um token da Bags ganha N SOL em taxas acumuladas até 31/12?",
      "taxas do criador Bags N SOL",
      "token Bags rende N SOL",
    ],
  ),
  laterRow(
    [47, "M", null, "F1", ["perle_badge"], Unit.Count, "count", true],
    PERLE,
    ["Will a perle_badge collection mint all its badges by 31 Dec?", "perle badges mint out", "all badges minted"],
    [
      "Uma coleção perle_badge emite todos os seus badges até 31/12?",
      "badges perle esgotam",
      "todos os badges emitidos",
    ],
  ),
  laterRow(
    [60, "M", null, "F3", ["Bags fee share", "S2"], Unit.Lamports, "compare", false],
    BAGS,
    [
      "Does Bags token A's creator earn more than token B's from the opening to day X?",
      "Bags A vs B fees",
      "Bags creator duel",
    ],
    [
      "O criador do token A da Bags ganha mais que o do token B da abertura até o dia X?",
      "taxas Bags A contra B",
      "duelo de criadores Bags",
    ],
  ),
  laterRow(
    [69, "M", null, "F3", ["Bags fee share", "S2"], Unit.Lamports, "compare", true],
    `${BAGS}; restated as YES/NO with the manipulable warning [FD 2026-11-17]`,
    [
      "Does Bags token A's creator earn more than token B's from the opening to day X?",
      "Bags creators A vs B",
      "Bags fees duel",
    ],
    [
      "O criador do token A da Bags ganha mais que o do token B da abertura até o dia X?",
      "criadores Bags A contra B",
      "duelo de taxas Bags",
    ],
  ),
  laterRow(
    [82, "M", null, "F2", ["Bags fee share", "S2"], Unit.Lamports, "fees", true],
    `${BAGS}; restated as YES/NO with the manipulable warning [FD 2026-11-17]`,
    [
      "Does a Bags token's creator earn N SOL or more from the opening to day X?",
      "Bags creator over N SOL",
      "Bags fees above or below",
    ],
    [
      "O criador de um token da Bags ganha N SOL ou mais da abertura até o dia X?",
      "criador Bags acima de N SOL",
      "taxas Bags acima ou abaixo",
    ],
  ),
  laterRow(
    [94, "M", null, "F1", ["perle_badge"], Unit.Count, "count", true],
    `${PERLE}; restated as YES/NO with the warning [FD 2026-11-17]`,
    ["Does a perle_badge collection mint out by day X?", "perle badges mint out by X", "collection sold out by X"],
    ["Uma coleção perle_badge esgota até o dia X?", "badges perle esgotam até X", "coleção esgotada até X"],
  ),
  laterRow(
    [103, "M", null, "F3", ["R3"], Unit.Lamports, "ledger", true],
    `${R3_FEES}; restated as YES/NO with the manipulable warning [FD 2026-11-17]`,
    [
      "Does Raydium pay more network fees than Meteora from the opening to day X?",
      "Raydium vs Meteora fees",
      "network fees duel",
    ],
    [
      "A Raydium paga mais taxas de rede que a Meteora da abertura até o dia X?",
      "taxas Raydium contra Meteora",
      "duelo de taxas de rede",
    ],
  ),
];
