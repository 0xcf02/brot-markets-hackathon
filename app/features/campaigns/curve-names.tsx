/**
 * Purpose: graduation curves named on every screen (curve-name.ts): the reviewed names, which the root layout reads on
 *          the server from content/account-names.json and hands down once, and `useCurveNames`, which names any pool
 *          from them or, for the others, from its token's ticker read in the browser (curve-tokens.ts). A pool not read
 *          yet, or whose read failed, is "Token (…7Dny)"; a reviewed pool is named at once. Then `useNamedCards`, the
 *          list's cards with their curves named. Since Sprint 43 every pool is read, the reviewed ones too, for its
 *          token's mint (`useCurveTokens`'s `tokenOf`, what TokenLabel shows), and the name's suffix is the mint's.
 * Version: 0.3.0 (Sprint 43: a pool-average campaign's pool named and its unit; 0.2.0, the token of each curve, its
 *          mint in the name; 0.1.0, the curves named)
 * Sprint:  the sixth kind's site, after 05; 43
 */
"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { AccountName } from "@brot/sdk/schemas";

import { rpc } from "@/lib/rpc";
import type { TokenRef } from "../tokens/token-ref";
import { curveName, curveToken, reviewedCurves } from "./curve-name";
import { pageCache, readCurveTokens, type CurveTokens } from "./curve-tokens";
import { cardTitle, type Card } from "./model";
import { poolAssetOf, poolShift, type PoolUnit } from "./pool-unit";

const Reviewed = createContext<ReadonlyMap<string, string>>(new Map());

export function CurveNamesProvider({ names, children }: { names: readonly AccountName[]; children: ReactNode }) {
  const reviewed = useMemo(() => reviewedCurves(names), [names]);
  return <Reviewed.Provider value={reviewed}>{children}</Reviewed.Provider>;
}

/** What the page already knows of `pools`: the reads that settled before this screen mounted. */
const settledOf = (pools: readonly string[]): CurveTokens =>
  new Map(pools.filter((p) => pageCache.settled.has(p)).map((p) => [p, pageCache.settled.get(p) ?? null]));

export type CurveLookup = {
  nameOf: (pool: string) => string;
  tokenOf: (pool: string) => TokenRef | null;
  /** Sprint 43: a CPMM pool's unit, once read (a pool-average campaign's target is printable only then). */
  unitOf: (pool: string) => PoolUnit | null;
};

/** For `pools` (each read once a page): each one's name and, once read, its token. */
export function useCurveTokens(pools: readonly string[]): CurveLookup {
  const reviewed = useContext(Reviewed);
  const wanted = [...new Set(pools)].sort();
  const key = wanted.join(",");
  const [tokens, setTokens] = useState<CurveTokens>(() => settledOf(wanted));
  useEffect(() => {
    if (!key) return;
    let live = true;
    readCurveTokens(rpc, key.split(",")).then(
      (read) => live && setTokens(read),
      () => undefined, // the pools stay "Token (…7Dny)"; the next screen asks again
    );
    return () => {
      live = false;
    };
  }, [key]);
  return useMemo(() => {
    const known = (pool: string) => ({ reviewed: reviewed.get(pool), ...tokens.get(pool) });
    return {
      nameOf: (pool) => curveName(pool, known(pool)),
      tokenOf: (pool) => curveToken(known(pool)),
      unitOf: (pool) => tokens.get(pool)?.unit ?? null,
    };
  }, [reviewed, tokens]);
}

/** A function that names each pool, for `pools` (useCurveTokens's `nameOf`). */
export const useCurveNames = (pools: readonly string[]): ((pool: string) => string) => useCurveTokens(pools).nameOf;

/** A card titled by its token; a pool's also with its "TICKER/QUOTE" asset and its decimals' shift (pool-unit.ts). */
function named(c: Card, name: string, token: TokenRef | null, unit: PoolUnit | null): Card {
  const card = { ...c, title: cardTitle(c, name, unit), token };
  return unit ? { ...card, asset: poolAssetOf(token?.ticker ?? null, unit), priceExponent: poolShift(unit) } : card;
}

/** The kinds a token names: a graduation campaign's curve, and (Sprint 43) a pool-average campaign's pool. */
export const TOKEN_KINDS: readonly string[] = ["DbcGraduated", "PoolPriceAverage"];

/** The cards with each curve's or pool's campaign titled by its token, and its token once read. */
export function useNamedCards(cards: readonly Card[]): Card[] {
  const pools = useMemo(() => cards.filter((c) => TOKEN_KINDS.includes(c.kind)).map((c) => c.metricAccount), [cards]);
  const { nameOf, tokenOf, unitOf } = useCurveTokens(pools);
  return useMemo(
    () =>
      cards.map((c) =>
        TOKEN_KINDS.includes(c.kind) ? named(c, nameOf(c.metricAccount), tokenOf(c.metricAccount), unitOf(c.metricAccount)) : c,
      ),
    [cards, nameOf, tokenOf, unitOf],
  );
}
