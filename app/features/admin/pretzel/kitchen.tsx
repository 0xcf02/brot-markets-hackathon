/**
 * Purpose: the Kitchen page: the partner's own sandbox, its state (running or not, since when, the size of his home
 *          folder), start, stop and rebuild (two steps), the first-time steps to sign in to his own Claude and GitHub
 *          inside it, and its console.
 * Version: 0.1.0
 * Sprint:  Pretzel F2 (2026-11-02)
 */
"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { WriteResult } from "../discord/form-bits";
import { KITCHEN, kb, kitchenState, when } from "./chef-copy";
import type { Kitchen } from "./chef-schemas";
import { KitchenConsole } from "./console";
import { usePretzelWrite } from "./use-write";

export function KitchenView({ kitchen }: { kitchen: Kitchen }) {
  const { state, send } = usePretzelWrite();
  const [rebuilding, setRebuilding] = useState(false);
  const busy = state.step === "busy";
  const act = (action: "start" | "stop" | "rebuild") => send("POST", "/kitchen", { action });

  return (
    <div className="space-y-5">
      <Card as="section" aria-labelledby="pretzel-kitchen" className="space-y-3 p-4">
        <h2 id="pretzel-kitchen" className="panel-head">
          {KITCHEN.title}
        </h2>
        <p className="m-0 text-sm text-muted">{KITCHEN.intro}</p>
        {kitchen.manager === "down" ? (
          <Notice tone="warn">{kitchenState(kitchen)}</Notice>
        ) : (
          <p className="m-0 text-sm" data-testid="kitchen-state">
            {kitchenState(kitchen)}
          </p>
        )}
        <dl className="m-0 grid grid-cols-1 gap-x-6 gap-y-1 text-sm min-[640px]:grid-cols-3">
          <div>
            <dt className="text-xs text-dim">Started</dt>
            <dd className="m-0">{when(kitchen.startedAt)}</dd>
          </div>
          <div>
            <dt className="text-xs text-dim">Last used</dt>
            <dd className="m-0">{when(kitchen.lastUsedAt)}</dd>
          </div>
          <div>
            <dt className="text-xs text-dim">Home folder</dt>
            <dd className="m-0">{kb(kitchen.homeKb)}</dd>
          </div>
        </dl>
        <div className="flex flex-wrap gap-1.5">
          {kitchen.running ? (
            <Button variant="secondary" small disabled={busy} onClick={() => act("stop")}>
              Stop
            </Button>
          ) : (
            <Button small disabled={busy || kitchen.manager === "down"} onClick={() => act("start")}>
              Start
            </Button>
          )}
          {rebuilding ? (
            <>
              <Button
                variant="secondary"
                small
                disabled={busy}
                onClick={() => act("rebuild").then(() => setRebuilding(false))}
              >
                Rebuild now
              </Button>
              <Button variant="quiet" small onClick={() => setRebuilding(false)}>
                Keep it
              </Button>
            </>
          ) : (
            <Button variant="quiet" small disabled={busy || !kitchen.exists} onClick={() => setRebuilding(true)}>
              Rebuild…
            </Button>
          )}
        </div>
        {rebuilding ? <p className="m-0 text-xs text-muted">{KITCHEN.rebuildWarn}</p> : null}
        <WriteResult state={state} done="Done." />
      </Card>
      <Card as="section" aria-labelledby="pretzel-first" className="space-y-2 p-4">
        <h2 id="pretzel-first" className="panel-head">
          The first time
        </h2>
        <ol className="m-0 space-y-1 pl-5 text-sm">
          {KITCHEN.firstTime.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </Card>
      <Card as="section" aria-labelledby="pretzel-console" className="space-y-3 p-4">
        <h2 id="pretzel-console" className="panel-head">
          {KITCHEN.console}
          <span className="hint">{KITCHEN.consoleHint}</span>
        </h2>
        <KitchenConsole />
      </Card>
    </div>
  );
}
