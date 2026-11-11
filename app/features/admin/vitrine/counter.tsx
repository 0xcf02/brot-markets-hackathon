/**
 * Purpose: the counter, the leads that bit, those waiting on us first (at most 20): each by its name, email (a
 *          mailto link) and X/Telegram handle when it typed one (Lucas, 2026-11-02), then its code and category, its
 *          stage, whether a person replied, its Croissant request, its open call request with the two times it
 *          proposed (Bernardo picks one in Discord), then points, slides read and the last thing it did. A partner
 *          moves a lead to "in conversation", "won" or "lost", and releases or denies a waiting Croissant. A release
 *          sends the investor an email (n8n's brot-croissant flow), so it asks once more before it goes.
 * Version: 0.3.0 (2026-11-03: replies and open call requests)
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02)
 */
"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { Chip, type Tone } from "../discord/chip";
import { COUNTER, croissantOf, eventOf, stageOf, whole } from "./copy";
import type { Lead } from "./schemas";
import { useVitrineWrite } from "./use-write";
import { When } from "./when";

const TONE: Record<string, Tone> = {
  hot: "danger",
  warm: "review",
  call: "open",
  won: "paid",
  lost: "closed",
  cold: "closed",
};

function Actions({ lead }: { lead: Lead }) {
  const { state, send } = useVitrineWrite();
  const [confirm, setConfirm] = useState<"approve" | "deny" | null>(null);
  const busy = state.step === "busy";
  const waiting = lead.croissant?.status === "requested";
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {(["call", "won", "lost"] as const)
        .filter((s) => s !== lead.stage)
        .map((s) => (
          <Button
            key={s}
            variant="secondary"
            small
            disabled={busy}
            onClick={() => send(`/leads/${lead.id}/stage`, { stage: s })}
          >
            {stageOf(s)}
          </Button>
        ))}
      {waiting && !confirm ? (
        <>
          <Button small disabled={busy} onClick={() => setConfirm("approve")}>
            Release Croissant
          </Button>
          <Button variant="quiet" small disabled={busy} onClick={() => setConfirm("deny")}>
            Deny
          </Button>
        </>
      ) : null}
      {waiting && confirm ? (
        <>
          <Button
            small
            disabled={busy}
            onClick={() =>
              void send(`/croissant/${lead.croissant?.id}`, { decision: confirm }).then(() => setConfirm(null))
            }
          >
            {confirm === "approve" ? "Yes, release and email" : "Yes, deny"}
          </Button>
          <Button variant="quiet" small disabled={busy} onClick={() => setConfirm(null)}>
            Cancel
          </Button>
        </>
      ) : null}
      {state.step === "failed" ? <Notice tone="danger">{state.message}</Notice> : null}
    </div>
  );
}

export function Counter({ leads }: { leads: Lead[] }) {
  return (
    <Card as="section" aria-labelledby="vitrine-counter" className="space-y-3 p-5" data-testid="vitrine-counter">
      <h2 id="vitrine-counter" className="panel-head">
        The counter
        <span className="hint">leads that bit, warmest first</span>
      </h2>
      {leads.length === 0 ? (
        <p className="m-0 text-sm text-muted">No lead has bitten yet.</p>
      ) : (
        <ul className="m-0 list-none divide-y divide-line p-0">
          {leads.map((l) => (
            <li
              key={l.id}
              className="grid grid-cols-1 gap-2 py-3 md:grid-cols-[minmax(0,1fr)_auto]"
              data-testid="counter-lead"
            >
              <div className="min-w-0 space-y-1">
                <p className="m-0 flex flex-wrap items-center gap-x-2 text-sm" data-testid="counter-who">
                  <strong className="font-semibold">{l.name ?? "No name"}</strong>
                  {l.email ? (
                    <a className="break-all text-muted underline" href={`mailto:${l.email}`}>
                      {l.email}
                    </a>
                  ) : null}
                  {l.handle ? <span className="text-muted">{l.handle}</span> : null}
                </p>
                <p className="m-0 flex flex-wrap items-center gap-2 text-sm">
                  <code className="font-mono text-xs">{l.code}</code>
                  <span className="text-dim">cat. {l.category ?? "—"}</span>
                  <Chip tone={TONE[l.stage] ?? "closed"}>{stageOf(l.stage)}</Chip>
                  {l.replied ? <Chip tone="open">{COUNTER.replied}</Chip> : null}
                  {l.croissant ? (
                    <Chip tone={l.croissant.status === "requested" ? "review" : "paid"}>
                      {croissantOf(l.croissant.status)}
                    </Chip>
                  ) : null}
                  {l.call ? <Chip tone="review">{COUNTER.call}</Chip> : null}
                </p>
                {l.call ? (
                  <p className="m-0 text-xs" data-testid="counter-call">
                    {COUNTER.times} <When iso={l.call.slot1} /> {COUNTER.or} <When iso={l.call.slot2} />.{" "}
                    <span className="text-muted">{COUNTER.decide}</span>
                  </p>
                ) : null}
                <p className="m-0 text-xs text-muted">
                  {whole(l.points)} points · {whole(l.slides)} slides read
                  {l.profile ? ` · ${l.profile}` : ""}
                  {l.last ? (
                    <>
                      {" "}
                      · last {eventOf(l.last.type, l.last.detail)}, <When iso={l.last.at} />
                    </>
                  ) : null}
                </p>
              </div>
              <Actions lead={l} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
