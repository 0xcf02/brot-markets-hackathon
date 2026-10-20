/**
 * Purpose: the dashboard's three rankings, as tables a screen reader can walk: the campaigns with the most volume (with
 *          their kind, status, YES/NO split, entries and bakers, each a link to its page), the wallets that entered the
 *          most SOL, and the largest single entries (with their side and transaction). Addresses are shortened, every
 *          one a link to the explorer of the site's cluster; numbers align in tabular figures; a table wider than the
 *          screen scrolls inside its card.
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import Link from "next/link";
import type { ReactNode } from "react";
import type { AdminMetrics } from "@brot/sdk/schemas";

import { Card } from "@/components/ui/card";
import { shortAddress } from "@/lib/brot";
import { explorerAddress, explorerTx } from "@/lib/config";
import { ago, count, share, sol, solExact } from "./format";
import { KindLabel } from "./kind-label";

const TH = "border-b border-line py-2 pr-3 text-left text-xs font-medium text-dim";
const TD = "border-t border-line py-2.5 pr-3 align-middle";
const NUM = `${TD} text-right tabular-nums`;

/** `left`: how many leading columns hold text (left-aligned, as their cells); the rest are numbers, right-aligned. */
function Table(props: {
  id: string;
  title: string;
  hint?: string;
  head: readonly string[];
  left: number;
  children: ReactNode;
}) {
  return (
    <Card as="section" aria-labelledby={props.id} className="min-w-0 p-4">
      <h2 id={props.id} className="panel-head">
        {props.title}
        {props.hint ? <span className="hint">{props.hint}</span> : null}
      </h2>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr>
              {props.head.map((h, i) => (
                <th key={h} scope="col" className={i >= props.left ? `${TH} text-right` : TH}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>{props.children}</tbody>
        </table>
      </div>
    </Card>
  );
}

const Address = ({ value }: { value: string }) => (
  <a href={explorerAddress(value)} target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">
    <code className="text-[13px]">{shortAddress(value)}</code>
  </a>
);

const Empty = ({ span }: { span: number }) => (
  <tr>
    <td colSpan={span} className={`${TD} text-dim`}>
      No entries yet.
    </td>
  </tr>
);

export function TopCampaigns({ rows }: { rows: AdminMetrics["campaigns"]["top_by_volume"] }) {
  return (
    <Table
      id="admin-top-campaigns"
      title="Volume per campaign"
      hint="top 10"
      left={2}
      head={["Campaign", "Kind", "Volume", "YES", "Entries", "Bakers"]}
    >
      {rows.length === 0 ? <Empty span={6} /> : null}
      {rows.map((r) => (
        <tr key={`${r.address}#${r.opening}`}>
          <td className={TD}>
            <Link href={`/c/${r.id}`} className="font-medium underline-offset-2 hover:underline">
              #{r.id.length > 8 ? `${r.id.slice(0, 8)}…` : r.id}
            </Link>
            <span className="block text-xs text-dim">
              {r.status}
              {r.creator_is_team ? " · team" : ""}
            </span>
          </td>
          <td className={TD}>
            <KindLabel kind={r.kind} />
          </td>
          <td className={NUM} title={solExact(r.volume)}>
            {sol(r.volume)}
          </td>
          <td className={NUM}>{share(r.pool_yes, (BigInt(r.pool_yes) + BigInt(r.pool_no)).toString())}</td>
          <td className={NUM}>{count(r.entries)}</td>
          <td className={NUM}>{count(r.bakers)}</td>
        </tr>
      ))}
    </Table>
  );
}

export function TopWallets({ rows }: { rows: AdminMetrics["wallets"]["top_by_volume"] }) {
  return (
    <Table
      id="admin-top-wallets"
      title="Wallets by volume"
      hint="top 10"
      left={2}
      head={["#", "Wallet", "Volume", "Entries", "Campaigns"]}
    >
      {rows.length === 0 ? <Empty span={5} /> : null}
      {rows.map((r, i) => (
        <tr key={r.wallet}>
          <td className={`${TD} font-display text-lg tabular-nums text-dim`}>{i + 1}</td>
          <td className={TD}>
            <Address value={r.wallet} />
          </td>
          <td className={NUM} title={solExact(r.volume)}>
            {sol(r.volume)}
          </td>
          <td className={NUM}>{count(r.entries)}</td>
          <td className={NUM}>{count(r.campaigns)}</td>
        </tr>
      ))}
    </Table>
  );
}

export function LargestEntries({ rows, now }: { rows: AdminMetrics["wallets"]["largest_entries"]; now: string }) {
  return (
    <Table
      id="admin-largest"
      title="Largest entries"
      hint="top 10"
      left={1}
      head={["Wallet", "Amount", "Side", "When", ""]}
    >
      {rows.length === 0 ? <Empty span={5} /> : null}
      {rows.map((r) => (
        <tr key={r.signature}>
          <td className={TD}>
            <Address value={r.wallet} />
          </td>
          <td className={NUM} title={solExact(r.amount)}>
            {sol(r.amount)}
          </td>
          <td className={`${NUM} font-semibold ${r.side === "yes" ? "text-yes-fg" : "text-no-fg"}`}>
            {r.side.toUpperCase()}
          </td>
          <td className={`${NUM} text-muted`}>{ago(r.block_time, now)}</td>
          <td className={`${TD} text-right`}>
            <a href={explorerTx(r.signature)} target="_blank" rel="noreferrer" className="text-xs text-accent-soft">
              tx
            </a>
          </td>
        </tr>
      ))}
    </Table>
  );
}
