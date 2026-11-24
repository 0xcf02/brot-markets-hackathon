/**
 * Purpose: a kind 19 campaign's Cake records in its proof panel, from the read API's route (./route.ts), under its three
 *          rules: "not final yet" until the route says final; a voided Cake's values named as recorded, never as its
 *          result; an incomplete index said so. Each subject by its name, each value in its unit (a price by its
 *          exponent, a pool's SOL per token at 10^12, a pool's size in SOL), each record's marks (published late, scale
 *          changed). Nothing while the route has not answered or knows no Cake.
 * Version: 0.1.0
 * Sprint:  47 (lane qw)
 */
"use client";

import { useEffect, useState } from "react";
import type { CakeRoute } from "@brot/sdk/schemas";

import { useAnswerNames } from "./answer-names";
import { CAKE_COPY } from "./copy";
import { nameOf, recordsHeadline, recordText } from "./records";
import { cakeRouteView, fetchCakeRoute } from "./route";

export function CakeRecords({ address, final, opening }: { address: string; final: boolean; opening?: number }) {
  const names = useAnswerNames();
  const [route, setRoute] = useState<CakeRoute | null>(null);
  useEffect(() => {
    let live = true;
    fetchCakeRoute(address, undefined, undefined, opening).then(
      (r) => live && setRoute(r),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [address, opening]);
  if (!route) return null;
  const view = cakeRouteView(route);
  return (
    <div className="mt-3 space-y-1 text-sm" data-testid="cake-records">
      <p className="m-0 font-semibold">{CAKE_COPY.records.title}</p>
      <p className="m-0">{recordsHeadline(view, names, final)}</p>
      {view.incomplete ? <p className="m-0 text-warn">{CAKE_COPY.records.incomplete}</p> : null}
      {route.subjects.map((s) => (
        <p key={s.key} className="m-0 text-xs text-muted tabular-nums">
          {nameOf(s.key)}: {CAKE_COPY.records.start} {recordText(s.source, s.baseline, view.incomplete)} · {CAKE_COPY.records.end}{" "}
          {recordText(s.source, s.measure, view.incomplete)}
        </p>
      ))}
    </div>
  );
}
