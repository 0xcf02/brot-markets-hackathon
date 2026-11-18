/**
 * Purpose: the catalogue's rows that open on devnet today on a kind other than the Pyth price kinds
 *          (QUESTION-EXPANSION-INVENTORY.md section 5, "Build: none", class D or H): 18 to 24 and 75, on kinds 1, 2, 3,
 *          4, 5 and 7, and the helper both open files build their rows with (the price rows: ./rows-price.ts). The
 *          first English example is the inventory's "devnet equivalent", the second the census's question as written
 *          (75's census question was restated, so both are the inventory's), the third and every Portuguese one this
 *          lane's proposals [PROP].
 * Version: 0.1.0
 * Sprint:  44 (lane qw)
 */
import { ReaderKind, Unit } from "../../idl/generated/types";
import { MANIPULABLE_KINDS } from "./manipulable";
import { KIND_TEMPLATES as T, WORDS as W, type Template, type WordList } from "./templates";
import type { CatalogueRow, FormatCode, CatalogueStatus } from "./types";

export type Shape = [FormatCode, string[], Unit | null, Template, WordList];

/** A row that opens today: its manipulable flag and sentence follow its kind (./manipulable.ts). */
export const openRow = (
  n: number,
  status: CatalogueStatus,
  kind: ReaderKind,
  shape: Shape,
  en: string[],
  pt: string[],
) => {
  const [format, reads, unit, template, words] = shape;
  const rule = MANIPULABLE_KINDS[kind];
  const examples = { en, pt };
  return {
    n,
    status,
    devnetBuildOpens: true,
    kind,
    format,
    reads,
    unit,
    template,
    words,
    examples,
    manipulable: !!rule,
    mover: rule?.mover ?? null,
  } satisfies CatalogueRow;
};

const K = ReaderKind;

export const OTHER_OPEN_ROWS: readonly CatalogueRow[] = [
  openRow(
    18,
    "H",
    K.PoolPriceAverage,
    ["F1", ["K7"], null, T.average, W.average],
    [
      "A token's average in a Raydium CPMM pool Brot makes on devnet",
      "Will FLOAT average at least 0.0000407 SOL (+10%) in its Raydium pool over the last 24 h of a 4-day campaign?",
      "token average +10% in its pool",
    ],
    [
      "A média de um token numa pool Raydium CPMM que a Brot cria na devnet",
      "O FLOAT fica em média em pelo menos 0,0000407 SOL (+10%) na sua pool Raydium nas últimas 24 h de uma campanha de 4 dias?",
      "média do token +10% na pool",
    ],
  ),
  openRow(
    19,
    "H",
    K.SupplyAtMost,
    ["F1", ["K1"], Unit.TokenUnits, T.supply, W.burn],
    [
      "A mint Brot makes on devnet falls to a supply (1% minimum distance)",
      "Will BONK's supply fall to 87.11 trillion (1% burned) by 31 Dec?",
      "burn 1% of the supply",
    ],
    [
      "Um mint que a Brot cria na devnet cai para um supply (distância mínima de 1%)",
      "O supply do BONK cai para 87,11 trilhões (1% queimado) até 31/12?",
      "queimar 1% do supply",
    ],
  ),
  openRow(
    20,
    "H",
    K.DammV2LockedAtLeast,
    ["F1", ["K2"], null, T.lock, W.lock],
    [
      "The locked liquidity of a DAMM v2 pool Brot makes rises 5%",
      "Will the locked liquidity of Meteora's SOL-USDC DAMM v2 pool Ft8FD9… rise 5% by 31 Dec?",
      "locked liquidity +5%",
    ],
    [
      "A liquidez travada de uma pool DAMM v2 que a Brot cria sobe 5%",
      "A liquidez travada da pool DAMM v2 SOL-USDC da Meteora Ft8FD9… sobe 5% até 31/12?",
      "liquidez travada +5%",
    ],
  ),
  openRow(
    21,
    "D",
    K.StakePoolTvlAtLeast,
    ["F1", ["K3"], Unit.Lamports, T.stakePool, W.pool],
    [
      "Devnet's JitoSOL pool (413.86 SOL at epoch 1,209) holds at least N SOL at epoch E",
      "Will the JitoSOL stake pool hold at least 10.25 million SOL at epoch 1100?",
      "JitoSOL pool at least N SOL",
    ],
    [
      "A pool JitoSOL da devnet (413,86 SOL na época 1.209) tem pelo menos N SOL na época E",
      "A stake pool JitoSOL tem pelo menos 10,25 milhões de SOL na época 1100?",
      "pool JitoSOL com pelo menos N SOL",
    ],
  ),
  openRow(
    22,
    "D",
    K.StakePoolTvlAtLeast,
    ["F1", ["K3"], Unit.Lamports, T.stakePool, W.pool],
    [
      "Devnet pool azFVdHtA… (1,230.91 SOL at 1,210) holds at least N SOL at epoch E",
      "Will BlazeStake's bSOL pool hold at least 900,000 SOL at epoch 1100?",
      "stake pool at least N SOL",
    ],
    [
      "A pool azFVdHtA… da devnet (1.230,91 SOL na 1.210) tem pelo menos N SOL na época E",
      "A pool bSOL da BlazeStake tem pelo menos 900.000 SOL na época 1100?",
      "stake pool com pelo menos N SOL",
    ],
  ),
  openRow(
    23,
    "D",
    K.StakeAtLeast,
    ["F1", ["K4"], Unit.Lamports, T.stake, W.stake],
    [
      "Devnet validator 7AETLyAG… (3,711,079 SOL) reaches N SOL of stake in epoch E",
      "Will Helius's validator reach 17.2 million SOL of stake in epoch 1095?",
      "validator stake N SOL",
    ],
    [
      "O validador 7AETLyAG… da devnet (3.711.079 SOL) chega a N SOL de stake na época E",
      "O validador da Helius chega a 17,2 milhões de SOL de stake na época 1095?",
      "stake do validador N SOL",
    ],
  ),
  openRow(
    24,
    "H",
    K.DbcGraduated,
    ["F1", ["K5"], Unit.Lamports, T.curve, W.curve],
    [
      "A DBC curve Brot launches on devnet graduates by Friday",
      "Will a token launched today on a Meteora DBC curve with an 85 SOL threshold graduate by Friday?",
      "curve graduates by Friday",
    ],
    [
      "Uma curva DBC que a Brot lança na devnet gradua até sexta",
      "Um token lançado hoje numa curva DBC da Meteora com limite de 85 SOL gradua até sexta?",
      "curva gradua até sexta",
    ],
  ),
  openRow(
    75,
    "D",
    K.StakePoolTvlAtLeast,
    ["F1", ["K3"], Unit.Lamports, T.stakePool, W.pool],
    [
      "Devnet's JitoSOL pool holds at least N SOL at epoch E (a deposit moves it)",
      "Devnet's JitoSOL pool holds at least N SOL at epoch E",
      "JitoSOL pool size at epoch E",
    ],
    [
      "A pool JitoSOL da devnet tem pelo menos N SOL na época E (um depósito move isso)",
      "A pool JitoSOL da devnet tem pelo menos N SOL na época E",
      "tamanho da pool JitoSOL na época E",
    ],
  ),
];
