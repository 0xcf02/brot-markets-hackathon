/**
 * Purpose: the frame of every v5 page of the team panel, on the server (Sprint 33): the guard, the panel's two private
 *          answers (ops/load.ts), the page's header, a notice for each source it needs that cannot answer (and for the
 *          ledger's statements when they are off or not ready), then the page's own body with what did answer. Each
 *          page renders again on every request: nothing here is cached.
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5)
 */
import type { ReactNode } from "react";
import type { AdminPanel, LedgerOverview } from "@brot/sdk/schemas";

import { Notice } from "@/components/ui/notice";
import { PageHead, SourceNotice } from "./frame";
import { loadPanelData } from "./load";

export async function V5Page(props: {
  id: string;
  title: string;
  line: string;
  needs: readonly ("ledger" | "indexer" | "statements")[];
  body: (ledger: LedgerOverview | null, indexer: AdminPanel | null) => ReactNode;
}) {
  const { ledger, indexer } = await loadPanelData();
  const statements = ledger.ok ? ledger.data.statements.state : null;
  return (
    <div className="space-y-5" data-testid={`admin-${props.id}-page`}>
      <PageHead title={props.title} line={props.line} />
      {props.needs.includes("ledger") ? <SourceNotice name="ledger" result={ledger} /> : null}
      {props.needs.includes("indexer") ? <SourceNotice name="indexer" result={indexer} /> : null}
      {props.needs.includes("statements") && statements !== null && statements !== "ok" ? (
        <Notice tone="warn">
          {statements === "off"
            ? "The ledger reads no indexer file (LEDGER_INDEXER_PATH), so the statements are off."
            : "The indexer's file is not complete right now (a transaction pending or a gap): the statements wait."}
        </Notice>
      ) : null}
      {props.body(ledger.ok ? ledger.data : null, indexer.ok ? indexer.data : null)}
    </div>
  );
}
