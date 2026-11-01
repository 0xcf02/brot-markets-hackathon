/**
 * Purpose: the ledger's API keys, their retention and their switch (Sprint 38): the purge drops day counts and names
 *          past retention; the keys' and the panel's signed texts are not interchangeable; and LEDGER_KEYS_ENABLED is
 *          off unless exactly `on`, off opening no file and mounting nothing.
 *          Filter: `bun test services/ledger -t "ledger's API keys, kept"`.
 * Version: 0.1.0
 * Sprint:  38 (the open API with keys, built switched off)
 */
import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { loadLedgerConfig } from "../src/config";
import { mountKeys } from "../src/keys/mount";
import { parseKeyRequest } from "../src/keys/request";
import { purgeKeys } from "../src/keys/usage";
import { parseRequest, requestText } from "../src/panel/request";
import { HASH, hex, NOW, SECRET, TOKEN, world } from "./keys-kit";

describe("the ledger's API keys, kept and switched", () => {
  test("the purge drops day counts past 90 days and the names of holders revoked 90 days ago", async () => {
    const w = await world();
    await w.issue("0000000000f1", HASH("4"));
    await w.issue("0000000000f2", HASH("5"));
    await w.useHash(HASH("4"));
    await w.act(w.team, "keys.revoke", "0000000000f1", { erase: false });
    expect(purgeKeys(w.store, NOW + 89 * 86_400)).toMatchObject({ usageRows: 0, holdersErased: 0 });
    expect(purgeKeys(w.store, NOW + 91 * 86_400)).toMatchObject({ usageRows: 1, holdersErased: 1 });
    const names = w.store.db.query("SELECT label FROM holders ORDER BY holder_id").all();
    expect(names).toEqual([{ label: null }, { label: "Example bot" }]); // the active key's holder keeps its name
  });

  test("the keys' and the panel's signed texts are not interchangeable", async () => {
    const w = await world();
    const keys = w.text(w.team, "keys.revoke", "0000000000aa", { erase: false });
    expect(parseRequest(keys)).toBeNull();
    const panel = requestText({
      ...{ purpose: "private.set", wallet: w.team.address, domain: "keys", subject: "0000000000aa" },
      ...{ payload: { erase: false }, issuedAt: NOW, nonce: hex(16) },
    });
    expect(parseKeyRequest(panel)).toBeNull();
    expect(parseKeyRequest(keys)?.purpose).toBe("keys.revoke");
  });

  test("the switch: off unless exactly on; off opens no file and mounts nothing", () => {
    const base = { LEDGER_DATA_DIR: "/tmp/x", LEDGER_PRICE_SOURCE: "off" };
    for (const value of [undefined, "", "On", " on", "yes", "1", "true"])
      expect(loadLedgerConfig({ ...base, LEDGER_KEYS_ENABLED: value }).keysEnabled).toBe(false);
    expect(loadLedgerConfig({ ...base, LEDGER_KEYS_ENABLED: "on" }).keysEnabled).toBe(true);
    const dir = mkdtempSync(join(tmpdir(), "brot-keys-off-"));
    try {
      const config = {
        dataDir: dir,
        cluster: "devnet" as const,
        panelToken: TOKEN,
        recordSigners: [],
        voucherAuthority: null,
      };
      const none = { store: null, mounted: [], domain: [] };
      expect(mountKeys({ ...config, keysEnabled: false, keysSecret: SECRET })).toEqual(none);
      expect(existsSync(join(dir, "keys.sqlite"))).toBe(false);
      // On without the secret: fail closed, no file, no route, the missing setting named (the fix round).
      const lines: Record<string, unknown>[] = [];
      expect(mountKeys({ ...config, keysEnabled: true, keysSecret: null }, { log: (l) => lines.push(l) })).toEqual(
        none,
      );
      expect(existsSync(join(dir, "keys.sqlite"))).toBe(false);
      expect(lines).toEqual([
        { event: "keys-refused", error: "LEDGER_KEYS_ENABLED is on but LEDGER_KEYS_SECRET_FILE is not set" },
      ]);
      const on = mountKeys({ ...config, keysEnabled: true, keysSecret: SECRET });
      expect(on.mounted.map((m) => m.prefix)).toEqual(["/internal/v1/panel/keys/", "/v1/keys/"]);
      expect(existsSync(join(dir, "keys.sqlite"))).toBe(true);
      on.store?.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
