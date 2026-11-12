/**
 * Purpose: graduation curves named on every screen (curve-name.ts): the reviewed names, which the root layout reads on
 *          the server from content/account-names.json and hands down once, and `useCurveNames`, which names any pool
 *          from them or, for the others, from its token's ticker read in the browser (curve-tokens.ts). A pool not read
 *          yet, or whose read failed, is "Token (…7Dny)"; a reviewed pool is named at once. Then `useNamedCards`, the
 *          list's cards with their curves named. Since Sprint 43 every pool is read, the reviewed ones too, for its
 *          token's mint (`useCurveTokens`'s `tokenOf`, what TokenLabel shows), and the name's suffix is the mint's.
 * Version: 0.2.0 (Sprint 43: the token of each curve, its mint in the name; 0.1.0, the curves named)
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

const Reviewed = createContext<ReadonlyMap<string, string>>(new Map());

export function CurveNamesProvider({ names, children }: { names: readonly AccountName[]; children: ReactNode }) {
  const reviewed = useMemo(() => reviewedCurves(names), [names]);
  return <Reviewed.Provider value={reviewed}>{children}</Reviewed.Provider>;
}

/** What the page already knows of `pools`: the reads that settled before this screen mounted. */
const settledOf = (pools: readonly string[]): CurveTokens =>
  new Map(pools.filter((p) => pageCache.settled.has(p)).map((p) => [p, pageCache.settled.get(p) ?? null]));

export type CurveLookup = { nameOf: (pool: string) => string; tokenOf: (pool: string) => TokenRef | null };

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
    return { nameOf: (pool) => curveName(pool, known(pool)), tokenOf: (pool) => curveToken(known(pool)) };
  }, [reviewed, tokens]);
}

/** A function that names each pool, for `pools` (useCurveTokens's `nameOf`). */
export const useCurveNames = (pools: readonly string[]): ((pool: string) => string) => useCurveTokens(pools).nameOf;

/** The cards with each graduation campaign's title naming its curve, and its token once read. */
export function useNamedCards(cards: readonly Card[]): Card[] {
  const pools = useMemo(() => cards.filter((c) => c.kind === "DbcGraduated").map((c) => c.metricAccount), [cards]);
  const { nameOf, tokenOf } = useCurveTokens(pools);
  return useMemo(
    () =>
      cards.map((c) =>
        c.kind === "DbcGraduated"
          ? { ...c, title: cardTitle(c, nameOf(c.metricAccount)), token: tokenOf(c.metricAccount) }
          : c,
      ),
    [cards, nameOf, tokenOf],
  );
}
