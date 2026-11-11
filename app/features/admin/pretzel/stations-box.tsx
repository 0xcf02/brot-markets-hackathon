/**
 * Purpose: the Stations box of the Pretzel tab's Usage (PRETZEL-F3.md §1 and §3): this month's video spend of the whole
 *          team against its ceiling (US$ 50 by default), what running clips hold, and the ceiling itself, which any
 *          partner may change here (0 to 2,000; Pretzel audits who did). Alerts go out at 80% and at 100%; past the
 *          ceiling the hub refuses new clips. Images and pages count in each key's own budget, above.
 * Version: 0.1.0
 * Sprint:  Pretzel F3 (2026-11-03)
 */
"use client";

import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, TextInput } from "@/components/ui/field";
import { WriteResult } from "../discord/form-bits";
import { StatTile } from "../dashboard/stat-tile";
import { usd } from "./copy";
import type { Stations } from "./station-schemas";
import { usePretzelWrite } from "./use-write";

export function StationsBox({ stations }: { stations: Stations }) {
  const { video } = stations;
  const { state, send } = usePretzelWrite();
  const [value, setValue] = useState(String(video.ceiling));
  const n = Number(value.replace(",", "."));
  const ok = value.trim() !== "" && Number.isFinite(n) && n >= 0 && n <= 2_000;
  const share = video.ceiling > 0 ? Math.round(((video.spent + video.held) / video.ceiling) * 100) : 0;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (ok) await send("PUT", "/stations/video", { monthlyUsd: Math.round(n * 100) / 100 });
  }

  return (
    <Card as="section" aria-label="Stations" className="space-y-3 p-4" data-testid="pretzel-stations">
      <header className="space-y-1">
        <h3 className="m-0 text-base font-semibold">Stations</h3>
        <p className="m-0 text-xs text-muted">
          Clips are capped for the whole team each month; alerts at 80% and 100%, and past the ceiling the hub refuses
          new clips. Images and pitch pages count in each key&apos;s own budget.
        </p>
      </header>
      <div className="grid grid-cols-1 gap-3 min-[560px]:grid-cols-3">
        <StatTile
          label="Video this month"
          value={usd(video.spent)}
          note={`${share}% of the ceiling`}
          accent
          testId="stations-video-spent"
        />
        <StatTile
          label="Held by running clips"
          value={usd(video.held)}
          note="released when each clip ends"
          testId="stations-video-held"
        />
        <StatTile label="Ceiling" value={usd(video.ceiling)} note={stations.month} testId="stations-ceiling" />
      </div>
      <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
        <Field label="Monthly video ceiling in US$" help="From 0 to 2,000." error={ok ? undefined : "From 0 to 2,000."}>
          {({ id, describedBy }) => (
            <TextInput
              id={id}
              inputMode="decimal"
              aria-describedby={describedBy}
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          )}
        </Field>
        <Button type="submit" variant="secondary" disabled={!ok || state.step === "busy"}>
          Save the ceiling
        </Button>
      </form>
      <WriteResult state={state} done="Ceiling saved." />
    </Card>
  );
}
