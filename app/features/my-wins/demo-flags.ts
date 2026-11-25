/**
 * Purpose: whether each kind 19 win in My wins and My entries is a house demonstration, from its Cake's decoded `flags`
 *          as the read API's Cake route serves them (`flags.house_demo`, from the Cake's `CakeCreated`, so it is known
 *          after the Cake is released too) [ORCH 2026-11-24]: QUESTION-FORMATS-SPEC section 7.9, rule 3, no
 *          demonstration in My wins nor in My entries' "Biggest win". A kind 19 win whose flag is not known yet is not
 *          listed until it is; a row whose kind is not known (no sentence) is asked too, and a 404 clears it (no Cake).
 * Version: 0.3.0 (Sprint 49: no request for a closed row whose item carries `house_demo`; 0.2.0, the fix round: rows of no known kind, and `useBestWin`)
 * Sprint:  47 (lane qw)
 *
 * One request to the read API per such campaign won, not per row (privacy review 6: never for a campaign the wallet
 * did not win); a row's opening is not known to the page, so the route answers for the address's latest opening (open
 * item: a reused address).
 */
"use client";

import { useEffect, useMemo, useState } from "react";

import { fetchCakeRoute } from "@/features/cake/route";
import { bestWinOf, winOf } from "@/features/my-entries/dashboard";
import type { Row } from "@/features/my-entries/model";
import { hiddenDemo } from "./model";

/** The campaigns whose rows may be demonstrations, each a house demonstration or not; absent while unknown. */
export function useDemoFlags(rows: readonly Row[]): ReadonlyMap<string, boolean> {
  const wanted = useMemo(() => {
    // Privacy review 6: only the wins (the rows My wins and "Biggest win" can show) are asked about.
    // Sprint 49: a closed row whose item already says it (`house_demo` true or false) is not asked about.
    const told = (r: Row) => r.sentence !== null && typeof r.houseDemo === "boolean";
    const maybe = (r: Row) => r.sentence === null || r.sentence?.kind === "CakeAnswer";
    const asked = rows.filter((r) => maybe(r) && !told(r) && winOf(r) !== null);
    const kind19 = new Set(asked.filter((r) => r.sentence?.kind === "CakeAnswer").map((r) => r.campaign));
    return [...new Set(asked.map((r) => r.campaign))].sort().map((c) => [c, kind19.has(c)] as const);
  }, [rows]);
  const key = wanted.map(([c, k]) => `${c}:${k}`).join(",");
  const [flags, setFlags] = useState<ReadonlyMap<string, boolean>>(new Map());
  useEffect(() => {
    if (wanted.length === 0) return;
    let live = true;
    void Promise.all(
      wanted.map(async ([campaign, kind19]) => {
        const route = await fetchCakeRoute(campaign).catch(() => undefined);
        // A 404 on a row of no known kind: no Cake, so no demonstration; on a kind 19 row: not indexed yet, unknown.
        const flag = route === undefined ? undefined : route === null ? (kind19 ? undefined : false) : route.flags.house_demo;
        return [campaign, flag] as const;
      }),
    ).then((pairs) => {
      if (!live) return;
      const known = pairs.filter((p): p is readonly [string, boolean] => p[1] !== undefined);
      setFlags(new Map(known));
    });
    return () => {
      live = false;
    };
    // `key` stands for `wanted`: the same campaigns do not read again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return flags;
}

/** My entries' "Biggest win", house demonstrations left out by their Cake's flag (red team M1, coordinator L2). */
export function useBestWin(rows: readonly Row[]) {
  const demos = useDemoFlags(rows);
  return useMemo(() => bestWinOf(rows.filter((r) => !hiddenDemo(r, demos))), [rows, demos]);
}
