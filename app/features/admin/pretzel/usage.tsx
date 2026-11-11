/**
 * Purpose: the Pretzel tab's Usage page, rendered on the server: a month at a time (links to the month before and
 *          after), the month's spend, requests and tokens and when the gateway was last read, then the spend by key, by
 *          partner, by model and by day. Every figure is what the gateway metered (LiteLLM's price table), not a bill.
 * Version: 0.1.0
 * Sprint:  Pretzel F1 (2026-11-01)
 */
import Link from "next/link";

import { StatTile } from "../dashboard/stat-tile";
import { DataTable, EmptyRow, NUM, TD } from "../discord/table";
import { shiftMonth, shortWallet, tokens, usd } from "./copy";
import type { Usage } from "./schemas";

const sum = <T,>(rows: readonly T[], f: (r: T) => number) => rows.reduce((s, r) => s + f(r), 0);
const MONTH_LINK =
  "inline-flex min-h-9 items-center rounded-sm border border-line px-3 text-[13px] text-muted hover:text-text";
const NONE = "Nothing this month.";

export function PretzelUsage({ usage }: { usage: Usage }) {
  const spent = sum(usage.byDay, (d) => d.spent);
  const requests = sum(usage.byDay, (d) => d.requests);
  const used = sum(usage.connections, (c) => c.input_tokens + c.output_tokens);
  const prev = shiftMonth(usage.month, -1);
  const next = shiftMonth(usage.month, 1);
  const read = usage.collectedAt;
  return (
    <div className="space-y-5" data-testid="pretzel-usage">
      <nav aria-label="Month" className="flex flex-wrap items-center gap-2">
        <Link className={MONTH_LINK} href={`/admin/pretzel/usage?month=${prev}`}>
          ← {prev}
        </Link>
        <span className="px-2 font-display text-xl font-bold">{usage.month}</span>
        {next <= new Date().toISOString().slice(0, 7) ? (
          <Link className={MONTH_LINK} href={`/admin/pretzel/usage?month=${next}`}>
            {next} →
          </Link>
        ) : null}
      </nav>
      <div className="grid grid-cols-1 gap-3 min-[560px]:grid-cols-2 min-[1000px]:grid-cols-4">
        <StatTile label="Spent" value={usd(spent)} note="metered by the gateway" accent testId="usage-spent" />
        <StatTile label="Requests" value={String(requests)} note="calls through Pretzel" testId="usage-requests" />
        <StatTile label="Tokens" value={tokens(used)} note="input and output" testId="usage-tokens" />
        <StatTile
          label="Last read"
          value={read ? read.slice(11, 16) : "never"}
          note={read ? `${read.slice(0, 10)} UTC, every minute` : "the gateway was not read yet"}
          testId="usage-collected"
        />
      </div>
      <DataTable
        id="usage-keys"
        title="By key"
        head={["Key", "Owner", "Spent", "Budget", "Requests", "Tokens"]}
        left={2}
      >
        {usage.connections.length === 0 ? <EmptyRow span={6} text={NONE} /> : null}
        {usage.connections.map((c) => (
          <tr key={c.id}>
            <td className={TD}>
              {c.label} <span className="text-xs text-dim">· {c.provider}</span>
            </td>
            <td className={TD}>{c.owner_role ?? "Team"}</td>
            <td className={NUM}>{usd(c.spent)}</td>
            <td className={NUM}>{c.budget === null ? "none" : usd(c.budget)}</td>
            <td className={NUM}>{c.requests}</td>
            <td className={NUM}>{tokens(c.input_tokens + c.output_tokens)}</td>
          </tr>
        ))}
      </DataTable>
      <div className="grid grid-cols-1 gap-5 min-[1000px]:grid-cols-2">
        <DataTable id="usage-partners" title="By partner" head={["Partner", "Spent", "Requests"]} left={1}>
          {usage.byMember.length === 0 ? <EmptyRow span={3} text={NONE} /> : null}
          {usage.byMember.map((m) => (
            <tr key={`${m.role}${m.wallet}`}>
              <td className={TD}>{m.wallet ? `${m.role} · ${shortWallet(m.wallet)}` : "Team keys"}</td>
              <td className={NUM}>{usd(m.spent)}</td>
              <td className={NUM}>{m.requests}</td>
            </tr>
          ))}
        </DataTable>
        <DataTable
          id="usage-models"
          title="By model"
          hint="top 15"
          head={["Model", "Spent", "Requests", "Tokens"]}
          left={1}
        >
          {usage.byModel.length === 0 ? <EmptyRow span={4} text={NONE} /> : null}
          {usage.byModel.map((m) => (
            <tr key={m.model}>
              <td className={`${TD} break-all`}>{m.model}</td>
              <td className={NUM}>{usd(m.spent)}</td>
              <td className={NUM}>{m.requests}</td>
              <td className={NUM}>{tokens(m.tokens)}</td>
            </tr>
          ))}
        </DataTable>
      </div>
      <DataTable id="usage-days" title="By day" hint="UTC" head={["Day", "Spent", "Requests"]} left={1}>
        {usage.byDay.length === 0 ? <EmptyRow span={3} text={NONE} /> : null}
        {usage.byDay.map((d) => (
          <tr key={d.day}>
            <td className={TD}>{d.day}</td>
            <td className={NUM}>{usd(d.spent)}</td>
            <td className={NUM}>{d.requests}</td>
          </tr>
        ))}
      </DataTable>
    </div>
  );
}
