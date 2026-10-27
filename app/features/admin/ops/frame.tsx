/**
 * Purpose: what every v5 page of the team panel shares on screen (Sprint 33): its header (title and one line on what
 *          it is), the notice when one of its sources cannot answer (the indexer, the ledger, the statements; never a
 *          URL or a token, only what to check), a short address with its full value on hover, an amount in SOL, and a
 *          time in UTC. Server-safe: no hook.
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5)
 */
import type { ReactNode } from "react";

import { Notice } from "@/components/ui/notice";
import { formatSol } from "@brot/sdk/read";
import type { PrivateFailure } from "./private";

const WHY: Record<PrivateFailure["reason"], string> = {
  not_configured: "is not configured on this server",
  unreachable: "did not answer",
  refused: "refused the panel's token",
  malformed: "answered in another shape than the panel reads",
  rejected: "refused the request",
};

export function PageHead({ title, line, children }: { title: string; line: string; children?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="m-0 font-display text-4xl font-bold">{title}</h1>
        <p className="m-0 max-w-prose text-sm text-muted">{line}</p>
      </div>
      {children}
    </header>
  );
}

/** A source's failure in words; nothing when it answered. */
export function SourceNotice({ name, result }: { name: string; result: { ok: true } | PrivateFailure }) {
  if (result.ok) return null;
  return (
    <Notice tone="warn">
      The {name} {WHY[result.reason]}
      {result.message ? `: ${result.message}` : ""}. The parts of this page that read it are left out.
    </Notice>
  );
}

export const Short = ({ value }: { value: string | null }) =>
  value === null ? (
    <span className="text-dim">none</span>
  ) : (
    <code title={value} className="text-text">
      {value.length > 12 ? `${value.slice(0, 4)}…${value.slice(-4)}` : value}
    </code>
  );

export const sol = (lamports: string | bigint) => `${formatSol(BigInt(lamports))} SOL`;
export const when = (t: number | null) =>
  t === null
    ? "—"
    : new Date(t * 1_000)
        .toISOString()
        .replace(/\.\d{3}Z$/, "Z")
        .replace("T", " ");
