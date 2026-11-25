/**
 * Purpose: the ledger's API keys (Sprint 38; keys/), no cluster, through the real handlers: no token, no answer; a key
 *          issued by a request a record signer signed, kept as its hash only, the same signed text refused a second
 *          time (and after a restart, from the file), a wallet off the list refused (the two-users rule: a viewer sees
 *          no label or contact), an email-shaped contact refused; `use` counts a request per key per UTC day and
 *          refuses past the quota, a revoked key at once (unknown and revoked answer alike); a rotation keeps the
 *          holder and quota and stops the old key in the same transaction; a revocation can erase the label and
 *          contact.
 *          Filter: `bun test services/ledger -t "ledger's API keys"`.
 * Version: 0.1.0
 * Sprint:  38 (the open API with keys, built switched off)
 */
import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createKeyPanelRoutes, KEYS_PANEL_PREFIX } from "../src/keys/routes";
import { KEYS } from "../src/keys/schema";
import { openDomain } from "../src/store";
import { HASH, NOW, world } from "./keys-kit";

describe("the ledger's API keys", () => {
  test("no token, no answer; a wrong token is 401", async () => {
    const w = await world();
    const off = createKeyPanelRoutes({
      store: w.store,
      token: null,
      signers: [],
      voucherAuthority: null,
      cluster: "devnet",
      now: () => NOW,
    });
    const url = new URL(`http://127.0.0.1${KEYS_PANEL_PREFIX}list?as=${w.team.address}`);
    expect((await off(new Request(url.href), url)).status).toBe(404);
    expect((await w.call(`list?as=${w.team.address}`, undefined, "x".repeat(40))).status).toBe(401);
  });

  test("a signer issues a key, kept as its hash; the same signed text twice is refused, after a restart too", async () => {
    const dir = mkdtempSync(join(tmpdir(), "brot-keys-"));
    try {
      const w = await world(openDomain(join(dir, "keys.sqlite"), KEYS));
      const message = await w.signed(
        w.team,
        w.text(w.team, "keys.issue", "a1b2c3d4e5f6", {
          hash: HASH("a"),
          label: "Bot A",
          contact: null,
          quota_daily: 5,
        }),
      );
      const first = await w.call("issue", message);
      expect(first.status).toBe(200);
      expect(await first.json()).toEqual({ key_id: "a1b2c3d4e5f6", holder_id: "holder-1" });
      expect((await w.call("issue", message)).status).toBe(401); // the memory's nonce
      w.store.close();
      const again = await world(openDomain(join(dir, "keys.sqlite"), KEYS), w.team);
      const replay = await again.call("issue", message);
      expect(replay.status).toBe(400); // the file's nonce, with another process's memory
      expect(((await replay.json()) as { error: { message: string } }).error.message).toContain("already used");
      const columns = (again.store.db.query("SELECT * FROM api_keys").all() as Record<string, unknown>[])[0]!;
      expect(Object.keys(columns).sort()).toEqual(
        [
          "hash",
          "holder_id",
          "issued_at",
          "issued_by",
          "key_id",
          "quota_daily",
          "replaced_by",
          "revoked_at",
          "revoked_by",
        ].sort(),
      );
      expect(columns.issued_by).toBe(`key:${w.team.address.slice(0, 12)}`);
      expect(columns.hash).toBe(HASH("a"));
      again.store.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a wallet off the list cannot issue; a viewer lists keys without labels or contacts", async () => {
    const w = await world();
    const stranger = await w.act(w.viewer, "keys.issue", "0000000000aa", {
      ...{ hash: HASH("b"), label: "Mine", contact: null, quota_daily: 1 },
    });
    expect(stranger.status).toBe(403);
    expect((await w.issue("0000000000bb", HASH("c"))).status).toBe(200);
    const asTeam = (await (await w.call(`list?as=${w.team.address}`)).json()) as {
      role: string;
      keys: { label: string | null; contact: string | null }[];
    };
    expect(asTeam.role).toBe("signer");
    expect(asTeam.keys[0]).toMatchObject({ label: "Example bot", contact: "@holder on Discord", status: "active" });
    const asViewer = (await (await w.call(`list?as=${w.viewer.address}`)).json()) as typeof asTeam;
    expect(asViewer.role).toBe("viewer");
    expect(asViewer.keys[0]).toMatchObject({ label: null, contact: null });
    expect((await w.call(`list?as=${w.viewer.address}&more=1`)).status).toBe(400);
  });

  test("an email-shaped contact, a field too many or a bad quota never verifies", async () => {
    const w = await world();
    for (const payload of [
      { hash: HASH("d"), label: "Bot", contact: "someone@example.com", quota_daily: 1 },
      { hash: HASH("d"), label: "Bot", contact: null, quota_daily: 1, email: "x" },
      { hash: HASH("d"), label: "Bot", contact: null, quota_daily: 0 },
      { hash: HASH("d"), label: " Bot", contact: null, quota_daily: 1 },
    ])
      expect((await w.act(w.team, "keys.issue", "0000000000cc", payload)).status).toBe(401);
  });

  test("use counts per UTC day and refuses past the quota; a revocation applies to the next request", async () => {
    const w = await world();
    await w.issue("0000000000dd", HASH("e"), 2);
    const first = (await (await w.useHash(HASH("e"))).json()) as Record<string, unknown>;
    expect(first).toMatchObject({ ok: true, key_id: "0000000000dd", quota_daily: 2, used: 1, day: "2027-12-28" });
    expect((await w.useHash(HASH("e"))).status).toBe(200);
    const over = await w.useHash(HASH("e"));
    expect(over.status).toBe(429);
    expect(((await over.json()) as { error: { code: string } }).error.code).toBe("quota_exhausted");
    w.tick(86_400); // the next UTC day
    expect((await w.useHash(HASH("e"))).status).toBe(200);
    expect((await w.useHash(HASH("f"))).status).toBe(401);
    expect((await w.act(w.team, "keys.revoke", "0000000000dd", { erase: false })).status).toBe(200);
    const revoked = await w.useHash(HASH("e"));
    expect(revoked.status).toBe(401);
    const errorOf = async (r: Response) => ((await r.json()) as { error: unknown }).error;
    expect(await errorOf(revoked)).toEqual(await errorOf(await w.useHash(HASH("f")))); // revoked and unknown alike
    const rows = w.store.db.query("SELECT * FROM usage").all();
    expect(rows).toEqual([
      { key_id: "0000000000dd", day: "2027-12-28", count: 2 },
      { key_id: "0000000000dd", day: "2027-12-29", count: 1 },
    ]);
  });

  test("a rotation keeps holder and quota and stops the old key; a revocation can erase the label and contact", async () => {
    const w = await world();
    await w.issue("0000000000ee", HASH("1"), 7);
    const rotated = await w.act(w.team, "keys.rotate", "0000000000ee", {
      new_key_id: "0000000000ef",
      new_hash: HASH("2"),
    });
    expect(await rotated.json()).toEqual({ key_id: "0000000000ef", replaced: "0000000000ee" });
    expect((await w.useHash(HASH("1"))).status).toBe(401);
    expect(await (await w.useHash(HASH("2"))).json()).toMatchObject({ key_id: "0000000000ef", quota_daily: 7 });
    const clash = await w.act(w.team, "keys.rotate", "0000000000ef", {
      new_key_id: "0000000000ee",
      new_hash: HASH("3"),
    });
    expect(clash.status).toBe(409);
    const erased = await w.act(w.team, "keys.revoke", "0000000000ef", { erase: true });
    expect(await erased.json()).toMatchObject({ revoked: true, erased: true });
    const holder = w.store.db.query("SELECT label, contact, erased_at FROM holders").get();
    expect(holder).toEqual({ label: null, contact: null, erased_at: NOW });
    const listed = (await (await w.call(`list?as=${w.team.address}`)).json()) as { keys: { erased: boolean }[] };
    expect(listed.keys.every((k) => k.erased)).toBe(true);
  });
});
