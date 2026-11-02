/**
 * Purpose: the team panel's Keys page on the server (Sprint 38; /admin/keys): the guard, then the ledger's key list read
 *          as the signed-in wallet (`/internal/v1/panel/keys/list?as=`, the panel's token, ops/private.ts), so the
 *          ledger's own settings decide whether labels and contacts are shown; the page's header, a notice when the
 *          ledger cannot answer (with its keys off, LEDGER_KEYS_ENABLED, the path is the panel's, which refuses it),
 *          a line on the switch, and the body (keys-view.tsx), given the panel's cluster (its settings' chain) for the
 *          signed texts. Rendered again on every request; nothing is cached; the browser never receives a token.
 * Version: 0.2.0 (the fix round: the cluster)
 * Sprint:  38 (the open API with keys, built switched off)
 */
import "server-only";

import { Notice } from "@/components/ui/notice";
import { requireAdminSession } from "../access/guard";
import { adminSettings } from "../access/settings";
import { PageHead, SourceNotice } from "../ops/frame";
import { callPrivate } from "../ops/private";
import { KeysListSchema } from "./schema";
import { KeysView } from "./keys-view";

export async function KeysPage() {
  const session = await requireAdminSession();
  const settings = adminSettings();
  const list = await callPrivate(
    settings?.ledger ?? null,
    `/internal/v1/panel/keys/list?as=${session.wallet}`,
    KeysListSchema,
  );
  return (
    <div className="space-y-5" data-testid="admin-keys-page">
      <PageHead
        title="API keys"
        line="Keys for the open API (bots and agents): issued, rotated and revoked here, each with a daily quota."
      />
      <Notice tone="info">
        The keyed API answers only while the read API runs with API_KEYS_ENABLED=on (deploy/vps/runbooks/api-keys.md); a
        key issued before that works from the flip.
      </Notice>
      <SourceNotice name="ledger" result={list} />
      {!list.ok && (list.reason === "refused" || list.reason === "rejected") ? (
        <Notice tone="warn">
          If the ledger runs without LEDGER_KEYS_ENABLED=on, it keeps no keys and answers no key route: that is the
          default until the flip.
        </Notice>
      ) : null}
      {list.ok ? <KeysView list={list.data} cluster={settings?.chain ?? "devnet"} /> : null}
    </div>
  );
}
