/**
 * Purpose: whether each kind 19 win in My wins is a house demonstration, from its Cake's decoded `flags` as the read
 *          API's Cake route serves them (`flags.house_demo`, from the Cake's `CakeCreated`, so it is known after the Cake
 *          is released too) [ORCH 2026-11-24]: QUESTION-FORMATS-SPEC section 7.9, rule 3, no demonstration in My wins.
 *          A kind 19 win whose flag is not known yet is not listed until it is.
 * Version: 0.1.0
 * Sprint:  47 (lane qw)
 */
"use client";

import { useEffect, useMemo, useState } from "react";

import { fetchCakeRoute } from "@/features/cake/route";
import type { Row } from "@/features/my-entries/model";

/** The kind 19 rows' campaigns, each a house demonstration or not; absent while unknown. */
export function useDemoFlags(rows: readonly Row[]): ReadonlyMap<string, boolean> {
  const wanted = useMemo(
    () => [...new Set(rows.filter((r) => r.sentence?.kind === "CakeAnswer").map((r) => r.campaign))].sort(),
    [rows],
  );
  const key = wanted.join(",");
  const [flags, setFlags] = useState<ReadonlyMap<string, boolean>>(new Map());
  useEffect(() => {
    if (wanted.length === 0) return;
    let live = true;
    void Promise.all(
      wanted.map(async (campaign) => {
        const route = await fetchCakeRoute(campaign).catch(() => undefined);
        return [campaign, route === undefined || route === null ? undefined : route.flags.house_demo] as const;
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
