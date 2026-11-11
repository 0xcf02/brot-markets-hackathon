/**
 * Purpose: the panel's route to the ledger carries the Keys page's acts (Sprint 38; one entry in ops/ledger-route.ts's
 *          allow-list): `keys/issue`, `keys/rotate` and `keys/revoke` are forwarded to the ledger's
 *          `/internal/v1/panel/keys/<act>` with the body intact, only when the signed text's wallet is the session's
 *          (a team member signs with the wallet it signed in with); the key list and any other key path are not
 *          reachable from the browser (the page reads the list on the server). Filter: `bun test tests/ -t "Keys acts"`.
 * Version: 0.1.0
 * Sprint:  38 (the open API with keys, built switched off)
 */
import { describe, expect, test } from "bun:test";

import type { AdminSettings } from "../../app/features/admin/access/settings";
import { keyRequestText } from "../../app/features/admin/keys/request-text";
import { ADMIN_SECTIONS } from "../../app/features/admin/sections";
import { createLedgerLimiter, handleLedger, type LedgerDeps } from "../../app/features/admin/ops/ledger-route";

const WALLET = `${"1".repeat(31)}T`;
const OTHER = `${"1".repeat(31)}U`;
const S: AdminSettings = {
  ...{ secret: "s".repeat(48), origin: "https://brot.markets", secure: true, basePath: "/dev0x", chain: "devnet" },
  ...{ indexer: null, bot: null, ledger: { url: "http://127.0.0.1:4203", token: "t".repeat(40) }, roles: new Map() },
  ...{ brioche: null, pretzel: null, vitrine: null },
};

function deps() {
  const seen: { url: string; body: unknown }[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    seen.push({ url, body: JSON.parse(String(init.body)) });
    return new Response(JSON.stringify({ key_id: "00000000000a", holder_id: "holder-1" }), { status: 200 });
  }) as unknown as typeof fetch;
  const d: LedgerDeps = {
    ...{ limiter: createLedgerLimiter(), settings: () => S, now: () => 1_800_000_000, fetcher },
    session: async () => ({ wallet: WALLET, expiresAt: 0 }),
  };
  return { seen, d };
}
const post = (body: unknown) =>
  new Request("https://brot.markets/dev0x/admin/ledger/keys", {
    method: "POST",
    headers: { origin: "https://brot.markets" },
    body: JSON.stringify(body),
  });
const signedBy = (wallet: string) => ({
  message: keyRequestText({
    act: "revoke",
    wallet,
    cluster: "devnet",
    subject: "00000000000a",
    payload: { erase: false },
  }),
  signature: "s",
});

describe("Keys acts through the panel's route", () => {
  test("issue, rotate and revoke reach the ledger's key routes with the body intact", async () => {
    const { seen, d } = deps();
    for (const act of ["issue", "rotate", "revoke"]) {
      const body = signedBy(WALLET);
      const r = await handleLedger(post(body), `keys/${act}`, d);
      expect(r.status).toBe(200);
      expect(seen.at(-1)).toEqual({ url: `http://127.0.0.1:4203/internal/v1/panel/keys/${act}`, body });
    }
  });

  test("another wallet's text, the list and any other key path never leave the site", async () => {
    const { seen, d } = deps();
    const other = await handleLedger(post(signedBy(OTHER)), "keys/revoke", d);
    expect(other.status).toBe(403);
    for (const path of ["keys/list", "keys/use", "keys", "keys/issue/x"])
      expect((await handleLedger(post(signedBy(WALLET)), path, d)).status).toBe(404);
    expect(seen).toEqual([]);
  });

  test("the sidebar names the page", () => {
    expect(ADMIN_SECTIONS.find((s) => s.id === "keys")).toMatchObject({ href: "/admin/keys", state: "live" });
  });
});
