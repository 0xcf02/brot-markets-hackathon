/**
 * Purpose: the catalogue's 14 price rows that open on devnet today (QUESTION-EXPANSION-INVENTORY.md section 5.1, 1 to
 *          14): a Pyth price touching a target (kind 0) or closing past it (kind 8), one campaign or a set of them
 *          (F13). The first English example is the inventory's "devnet equivalent", the second the census's question
 *          as written, the third and every Portuguese one this lane's proposals [PROP]. No Pyth price is moved
 *          cheaply (section 3.2): none carries the manipulable sentence.
 * Version: 0.1.0
 * Sprint:  44 (lane qw)
 */
import { ReaderKind, Unit } from "../../idl/generated/types";
import { openRow, type Shape } from "./rows-open";
import { KIND_TEMPLATES as T, WORDS as W } from "./templates";
import type { CatalogueRow, FormatCode } from "./types";

const K = ReaderKind;
const touch = (format: FormatCode = "F1"): Shape => [format, ["K0"], Unit.UsdPrice, T.priceTouch, W.price];
const falls: Shape = ["F1", ["K0"], Unit.UsdPrice, T.priceFalls, W.price];
const close: Shape = ["F1", ["K8"], Unit.UsdPrice, T.priceClose, W.close];

export const PRICE_ROWS: readonly CatalogueRow[] = [
  openRow(
    1,
    "D",
    K.PriceTouch,
    touch(),
    ["BTC touches $70,000 by 31 Dec", "Will BTC touch $70,000 by 31 Dec 2026?", "BTC 70k by year end"],
    ["BTC toca US$70.000 até 31/12", "O BTC toca US$70.000 até 31/12/2026?", "BTC 70 mil até o fim do ano"],
  ),
  openRow(
    2,
    "D",
    K.PriceTouch,
    falls,
    ["ETH falls to $1,600 by 30 Nov", "Will ETH fall to $1,600 by 30 Nov?", "ETH below 1600"],
    ["ETH cai para US$1.600 até 30/11", "O ETH cai para US$1.600 até 30/11?", "ETH abaixo de 1600"],
  ),
  openRow(
    3,
    "D",
    K.PriceTouch,
    falls,
    ["WIF falls 10% by 23 Nov", "Will WIF fall 10% (to $0.119) by 23 Nov?", "WIF -10%"],
    ["WIF cai 10% até 23/11", "O WIF cai 10% (para US$0,119) até 23/11?", "WIF -10%"],
  ),
  openRow(
    4,
    "D",
    K.PriceTouch,
    touch(),
    ["SOL rises 1% in 15 minutes", "Will SOL rise 1% (to $72.00) in the next 15 minutes?", "SOL +1% in 15 min"],
    ["SOL sobe 1% em 15 minutos", "O SOL sobe 1% (para US$72,00) nos próximos 15 minutos?", "SOL +1% em 15 min"],
  ),
  openRow(
    5,
    "D",
    K.PriceTouch,
    touch("F13"),
    ["SOL leaves ±3% by tomorrow, two campaigns", "Will SOL leave $69.12–$73.40 (±3%) by tomorrow?", "SOL ±3%"],
    ["SOL sai de ±3% até amanhã, duas campanhas", "O SOL sai da faixa de US$69,12 a US$73,40 até amanhã?", "SOL ±3%"],
  ),
  openRow(
    6,
    "D",
    K.PriceAtClose,
    close,
    [
      "SOL closes Friday 21:00 UTC at or above $72",
      "Will SOL close Friday 20 Nov, 21:00 UTC, at or above $72?",
      "SOL closes 72",
    ],
    [
      "SOL fecha sexta às 21:00 UTC em US$72 ou acima",
      "O SOL fecha sexta, 20/11, às 21:00 UTC, em US$72 ou acima?",
      "SOL fecha 72",
    ],
  ),
  openRow(
    7,
    "D",
    K.PriceAtClose,
    close,
    [
      "BTC closes the next hour above its opening price",
      "Will BTC close the next hour above where it opened?",
      "BTC up or down",
    ],
    [
      "BTC fecha a próxima hora acima do preço de abertura",
      "O BTC fecha a próxima hora acima de onde abriu?",
      "BTC sobe ou desce",
    ],
  ),
  openRow(
    8,
    "D",
    K.PriceTouch,
    touch("F13"),
    [
      "SOL at $80, $90 or $100 by 31 Dec, three campaigns",
      "SOL at $80, $90 or $100 by 31 Dec?",
      "SOL ladder 80 90 100",
    ],
    [
      "SOL a US$80, US$90 ou US$100 até 31/12, três campanhas",
      "SOL a US$80, US$90 ou US$100 até 31/12?",
      "escada SOL 80 90 100",
    ],
  ),
  openRow(
    9,
    "D",
    K.PriceTouch,
    touch(),
    ["Gold touches $4,000 by 31 Dec", "Will gold touch $4,000 an ounce by 31 Dec?", "gold 4000"],
    ["Ouro toca US$4.000 até 31/12", "O ouro toca US$4.000 a onça até 31/12?", "ouro 4000"],
  ),
  openRow(
    10,
    "D",
    K.PriceTouch,
    touch(),
    ["BONK touches $0.0000030", "Will BONK touch $0.0000030 by 31 Dec?", "BONK 0.000003"],
    ["BONK toca US$0,0000030", "O BONK toca US$0,0000030 até 31/12?", "BONK 0,000003"],
  ),
  openRow(
    11,
    "D",
    K.PriceTouch,
    touch(),
    ["PUMP touches $0.0035", "Will PUMP touch $0.0035 by 31 Dec?", "PUMP 0.0035"],
    ["PUMP toca US$0,0035", "O PUMP toca US$0,0035 até 31/12?", "PUMP 0,0035"],
  ),
  openRow(
    12,
    "D",
    K.PriceTouch,
    falls,
    ["FARTCOIN falls to $0.080", "Will FARTCOIN fall to $0.080 by 30 Nov?", "FARTCOIN below 0.08"],
    ["FARTCOIN cai para US$0,080", "O FARTCOIN cai para US$0,080 até 30/11?", "FARTCOIN abaixo de 0,08"],
  ),
  openRow(
    13,
    "D",
    K.PriceTouch,
    touch(),
    ["JUP reaches $0.30", "Will JUP reach $0.30 by 31 Dec?", "JUP 0.30"],
    ["JUP chega a US$0,30", "O JUP chega a US$0,30 até 31/12?", "JUP 0,30"],
  ),
  openRow(
    14,
    "D",
    K.PriceTouch,
    touch(),
    ["JitoSOL touches $100", "Will JitoSOL touch $100 by 31 Dec?", "JitoSOL 100"],
    ["JitoSOL toca US$100", "O JitoSOL toca US$100 até 31/12?", "JitoSOL 100"],
  ),
];
