/**
 * Purpose: the Pretzel tab's History page: the last 50 changes Pretzel recorded (a key added, checked, paused, given a
 *          budget or revoked), each with when, who (the role and the short wallet, never a name) and what.
 * Version: 0.1.0
 * Sprint:  Pretzel F1 (2026-11-01)
 */
import { DataTable, EmptyRow, TD } from "../discord/table";
import type { Audit } from "./schemas";

const ACTIONS: Record<string, string> = {
  "connection.add": "Added a key",
  "connection.check": "Checked a key",
  "connection.change": "Changed a key",
  "connection.revoke": "Revoked a key",
};

export function PretzelHistory({ audit }: { audit: Audit }) {
  return (
    <DataTable
      id="pretzel-history"
      title="History"
      hint="the last 50 changes"
      head={["When", "Who", "What", "Key"]}
      left={4}
    >
      {audit.entries.length === 0 ? <EmptyRow span={4} text="Nothing recorded yet." /> : null}
      {audit.entries.map((e) => (
        <tr key={`${e.at}${e.action}${e.target}`}>
          <td className={`${TD} whitespace-nowrap`}>{`${e.at.slice(0, 16).replace("T", " ")} UTC`}</td>
          <td className={TD}>{e.actor}</td>
          <td className={TD}>{ACTIONS[e.action] ?? e.action}</td>
          <td className={TD}>{e.target ?? ""}</td>
        </tr>
      ))}
    </DataTable>
  );
}
