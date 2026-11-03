/**
 * Purpose: the Memory page: the three memories the chef reads before every order (the project's, the team's, the
 *          partner's own), each edited in place within its size, with who changed it last; and the chef's proposals
 *          waiting for a partner (the team's for anyone, his own for him), to accept or reject.
 * Version: 0.1.0
 * Sprint:  Pretzel F2 (2026-11-02)
 */
"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { TextArea, WriteResult } from "../discord/form-bits";
import { MEMORY, when } from "./chef-copy";
import type { Memories, MemoryScope, Proposal } from "./chef-schemas";
import { usePretzelWrite } from "./use-write";

function Editor({ scope, memories }: { scope: MemoryScope; memories: Memories }) {
  const now = memories[scope];
  const meta = MEMORY.scopes[scope];
  const [body, setBody] = useState(now?.body ?? "");
  const { state, send } = usePretzelWrite();
  const id = `memory-${scope}`;
  const over = body.length > meta.max;
  return (
    <Card as="section" aria-labelledby={id} className="space-y-2 p-4">
      <h2 id={id} className="panel-head">
        {meta.label}
        <span className="hint">{meta.hint}</span>
      </h2>
      <TextArea
        aria-labelledby={id}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        aria-invalid={over ? true : undefined}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="secondary"
          small
          disabled={over || state.step === "busy" || body === (now?.body ?? "")}
          onClick={() => send("PUT", `/memory/${scope}`, { body })}
        >
          Save
        </Button>
        <span className={over ? "text-xs text-error" : "text-xs text-dim"}>{`${body.length} / ${meta.max}`}</span>
        {now ? (
          <span className="text-xs text-dim">{`last changed ${when(now.updatedAt)} by ${now.updatedBy}`}</span>
        ) : null}
      </div>
      <WriteResult state={state} />
    </Card>
  );
}

function ProposalRow({ p }: { p: Proposal }) {
  const { state, send } = usePretzelWrite();
  const decide = (decision: "accept" | "reject") => send("POST", `/proposals/${p.id}`, { decision });
  return (
    <li className="space-y-1.5 border-t border-line pt-3 first:border-t-0 first:pt-0">
      <p className="m-0 text-xs text-dim">
        {`${p.scope === "team" ? "The team" : "Mine"} · ${p.op === "add" ? "add a line" : "replace all"} · ${p.proposedBy} · ${when(p.at)}`}
      </p>
      <div className="whitespace-pre-wrap break-words text-sm">{p.body}</div>
      <div className="flex gap-1.5">
        <Button variant="secondary" small disabled={state.step === "busy"} onClick={() => decide("accept")}>
          Accept
        </Button>
        <Button variant="quiet" small disabled={state.step === "busy"} onClick={() => decide("reject")}>
          Reject
        </Button>
      </div>
      <WriteResult state={state} />
    </li>
  );
}

export function MemoryView({ memories }: { memories: Memories }) {
  return (
    <div className="space-y-5">
      <p className="m-0 text-sm text-muted">{MEMORY.intro}</p>
      <Card as="section" aria-labelledby="memory-proposals" className="space-y-3 p-4">
        <h2 id="memory-proposals" className="panel-head">
          {MEMORY.proposals}
        </h2>
        {memories.proposals.length === 0 ? (
          <p className="m-0 text-sm text-muted">{MEMORY.noProposals}</p>
        ) : (
          <ul className="m-0 list-none space-y-3 p-0">
            {memories.proposals.map((p) => (
              <ProposalRow key={p.id} p={p} />
            ))}
          </ul>
        )}
      </Card>
      {(["project", "team", "mine"] as const).map((scope) => (
        <Editor key={`${scope}${memories[scope]?.updatedAt ?? ""}`} scope={scope} memories={memories} />
      ))}
    </div>
  );
}
