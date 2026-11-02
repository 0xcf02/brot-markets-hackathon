/**
 * Purpose: the Pretzel tab's Connections page, rendered on the server from Pretzel's overview: four tiles (this month's
 *          spend, the active keys, whether the gateway answers, the budget alerts), the form to add a key, and the
 *          table of keys with their owner, state, month spend against budget, requests and tokens, each with the
 *          actions its viewer may take. A key is only ever its provider and last four characters.
 * Version: 0.1.0
 * Sprint:  Pretzel F1 (2026-11-01)
 */
import { StatTile } from "../dashboard/stat-tile";
import { Chip, type Tone } from "../discord/chip";
import { DataTable, EmptyRow, NUM, TD } from "../discord/table";
import { AddConnectionForm } from "./add-form";
import { ConnectionActions } from "./connection-actions";
import { PROVIDER_NAMES, shortWallet, STATUS_NAMES, tokens, usd } from "./copy";
import type { Connection, Overview } from "./schemas";

const TONE: Record<Connection["status"], Tone> = {
  active: "paid",
  paused: "closed",
  revoked: "closed",
  error: "danger",
};
const at = (iso: string) => `${iso.slice(0, 16).replace("T", " ")} UTC`;

function Row({ c }: { c: Connection }) {
  const over = c.budget !== null && c.month.spent >= c.budget;
  return (
    <tr>
      <td className={TD}>
        <div className="font-medium text-text">{c.label}</div>
        <div className="text-xs text-dim">
          {PROVIDER_NAMES[c.provider]} · {c.hint ?? "subscription"}
          {c.lastError ? <span className="text-error"> · {c.lastError}</span> : null}
        </div>
        {c.canManage ? <ConnectionActions c={c} /> : null}
      </td>
      <td className={TD}>{c.owner ? `${c.owner.role ?? "Team"} · ${shortWallet(c.owner.wallet)}` : "Team"}</td>
      <td className={TD}>
        <Chip tone={TONE[c.status]}>{STATUS_NAMES[c.status]}</Chip>
      </td>
      <td className={`${NUM} ${over ? "text-error" : ""}`}>{usd(c.month.spent)}</td>
      <td className={NUM}>{c.budget === null ? "none" : usd(c.budget)}</td>
      <td className={NUM}>{c.month.requests}</td>
      <td className={NUM}>{tokens(c.month.inputTokens + c.month.outputTokens)}</td>
    </tr>
  );
}

export function PretzelConnections({ overview }: { overview: Overview }) {
  const live = overview.connections.filter((c) => c.status !== "revoked");
  const alerts = overview.alerts.filter((a) => a.period === overview.month);
  const up = overview.gateway === "up";
  return (
    <div className="space-y-5" data-testid="pretzel-connections">
      <div className="grid grid-cols-1 gap-3 min-[560px]:grid-cols-2 min-[1000px]:grid-cols-4">
        <StatTile
          label="Spent this month"
          value={usd(overview.total)}
          note={overview.month}
          accent
          testId="pretzel-total"
        />
        <StatTile
          label="Active keys"
          value={String(live.filter((c) => c.status === "active").length)}
          note={`${live.length} kept, revoked ones excluded`}
          testId="pretzel-keys"
        />
        <StatTile
          label="Gateway"
          value={up ? "Up" : "Down"}
          note={up ? "LiteLLM answers on loopback" : "Agents cannot call through Pretzel now"}
          testId="pretzel-gateway"
        />
        <StatTile
          label="Budget alerts"
          value={String(alerts.length)}
          note="this month, 80% and 100%"
          testId="pretzel-alerts"
        />
      </div>
      <AddConnectionForm />
      <DataTable
        id="pretzel-keys-table"
        title="Keys"
        hint={`${overview.month}, as the gateway counted`}
        head={["Connection", "Owner", "State", "Spent", "Budget", "Requests", "Tokens"]}
        left={3}
      >
        {overview.connections.length === 0 ? (
          <EmptyRow span={7} text="No key yet. Add the first one above." />
        ) : (
          overview.connections.map((c) => <Row key={c.id} c={c} />)
        )}
      </DataTable>
      {alerts.length > 0 ? (
        <DataTable id="pretzel-alerts-table" title="Alerts" head={["When", "Key", "Alert", "Discord"]} left={4}>
          {alerts.map((a) => (
            <tr key={`${a.at}${a.kind}${a.label}`}>
              <td className={TD}>{at(a.at)}</td>
              <td className={TD}>{a.label ?? "?"}</td>
              <td className={TD}>{a.kind === "budget_100" ? "Budget reached" : "80% of the budget"}</td>
              <td className={TD}>{a.sent_to_discord ? "sent" : "not sent"}</td>
            </tr>
          ))}
        </DataTable>
      ) : null}
    </div>
  );
}
