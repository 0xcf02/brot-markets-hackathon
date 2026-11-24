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
import { bytesToHex, feedLabel, feedSymbol, formatScaled, formatSol, hexToBytes } from "@brot/sdk/read";
import type { CakeRoute } from "@brot/sdk/schemas";

import { useAnswerNames } from "./answer-names";
import { CAKE_COPY } from "./copy";
import { cakeRouteView, fetchCakeRoute, type CakeRouteView } from "./route";

const nameOf = (key: string): string => {
  if (!/^[0-9a-f]{64}$/.test(key)) return `${key.slice(0, 4)}…${key.slice(-4)}`;
  const symbol = feedSymbol(bytesToHex(hexToBytes(key)));
  return symbol ? feedLabel(symbol) : `${key.slice(0, 8)}…`;
};

const valueOf = (source: string, value: string, exponent: number) => {
  const v = BigInt(value);
  if (source === "StakePoolYield") return `${formatScaled(v, -12)} SOL per token`;
  if (source === "StakePoolSize") return `${formatSol(v)} SOL`;
  return formatScaled(v, exponent);
};

type Rec = CakeRoute["subjects"][number]["baseline"];
const recordText = (source: string, r: Rec) =>
  r === null
    ? CAKE_COPY.records.none
    : `${valueOf(source, r.value, r.exponent)}${r.stale ? ` ${CAKE_COPY.records.late}` : ""}${r.exponent_changed ? ` ${CAKE_COPY.records.scale}` : ""}`;

function headline(view: CakeRouteView, names: { yes: string; no: string }): string {
  if (view.outcome.kind === "pending") return CAKE_COPY.records.pending;
  if (view.outcome.kind === "voided") return CAKE_COPY.records.voided(view.outcome.reason);
  const won = view.outcome.winners.map((i) => (i === 0 ? names.yes : i === 1 ? names.no : `answer ${i + 1}`));
  return CAKE_COPY.records.final(won.join(" and "));
}

export function CakeRecords({ address }: { address: string }) {
  const names = useAnswerNames();
  const [route, setRoute] = useState<CakeRoute | null>(null);
  useEffect(() => {
    let live = true;
    fetchCakeRoute(address).then(
      (r) => live && setRoute(r),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [address]);
  if (!route) return null;
  const view = cakeRouteView(route);
  return (
    <div className="mt-3 space-y-1 text-sm" data-testid="cake-records">
      <p className="m-0 font-semibold">{CAKE_COPY.records.title}</p>
      <p className="m-0">{headline(view, names)}</p>
      {view.incomplete ? <p className="m-0 text-warn">{CAKE_COPY.records.incomplete}</p> : null}
      {route.subjects.map((s) => (
        <p key={s.key} className="m-0 text-xs text-muted tabular-nums">
          {nameOf(s.key)}: {CAKE_COPY.records.start} {recordText(s.source, s.baseline)} · {CAKE_COPY.records.end}{" "}
          {recordText(s.source, s.measure)}
        </p>
      ))}
    </div>
  );
}
