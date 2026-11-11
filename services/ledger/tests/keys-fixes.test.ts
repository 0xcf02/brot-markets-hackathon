/**
 * Purpose: the ledger's API keys after Sprint 38's fix round: a key request written for another cluster is refused;
 *          a label shaped like an email is refused as a contact is, by the tightened rule (an `@` before a domain-like
 *          word, the "at ... dot" spellings), a policy aid; an erase waits while the holder still has an active key;
 *          the keys' own bound on signature checks (60 a minute); `/v1/keys/use` takes only a request proven by the
 *          shared secret within 30 s and with a fresh nonce, and every answer carries the ledger's HMAC; and the secret's
 *          setting refuses a short value. Filter: `bun test services/ledger -t "fix round"`.
 * Version: 0.1.0
 * Sprint:  38 (the open API with keys, built switched off; its fix round)
 */
import { describe, expect, test } from "bun:test";

import { loadLedgerConfig } from "../src/config";
import { answerMac } from "../src/keys/mac";
import { looksLikeEmail } from "../src/keys/request";
import { CLUSTER, HASH, hex, NOW, SECRET, world } from "./keys-kit";

const json = async (r: Response) => (await r.json()) as Record<string, any>;

describe("the ledger's API keys, the fix round", () => {
  test("a request written for another cluster never verifies", async () => {
    const w = await world();
    const payload = { hash: HASH("a"), label: "Bot", contact: null, quota_daily: 1 };
    const other = await w.signed(w.team, w.text(w.team, "keys.issue", "0000000000a1", payload, { cluster: "mainnet" }));
    expect((await json(await w.call("issue", other))).error.code).toBe("not_verified");
    const same = await w.signed(w.team, w.text(w.team, "keys.issue", "0000000000a1", payload, { cluster: CLUSTER }));
    expect((await w.call("issue", same)).status).toBe(200);
  });

  test("the email rule, on the label too: an @ before a domain, the at-dot spellings; handles pass", async () => {
    const refused = [
      "a@b.co",
      "ops @ example . org",
      "x at example dot com",
      "y [at] mail [dot] io",
      "z (at) b (dot) c",
    ];
    const passed = ["@holder on Discord", "Acme market maker", "t.me/acme_bot", "Bot at work", "@acme_bot"];
    for (const s of refused) expect(looksLikeEmail(s)).toBe(true);
    for (const s of passed) expect(looksLikeEmail(s)).toBe(false);
    const w = await world();
    const label = await w.act(w.team, "keys.issue", "0000000000a2", {
      ...{ hash: HASH("b"), label: "ops at example dot com", contact: null, quota_daily: 1 },
    });
    expect(label.status).toBe(401);
  });

  test("an erase waits while the holder still has an active key", async () => {
    const w = await world();
    await w.issue("0000000000a3", HASH("c"));
    await w.act(w.team, "keys.rotate", "0000000000a3", { new_key_id: "0000000000a4", new_hash: HASH("d") });
    const early = await w.act(w.team, "keys.revoke", "0000000000a3", { erase: true });
    expect([early.status, (await json(early)).error.message]).toEqual([
      400,
      "the holder still has an active key: revoke it first, then erase",
    ]);
    expect(w.store.db.query("SELECT label FROM holders").get()).toEqual({ label: "Example bot" });
    expect(await json(await w.act(w.team, "keys.revoke", "0000000000a4", { erase: true }))).toMatchObject({
      erased: true,
    });
  });

  test("at most 60 signature checks a minute on the keys' routes", async () => {
    const w = await world();
    const statuses: number[] = [];
    for (let i = 0; i < 61; i += 1) {
      const text = w.text(w.viewer, "keys.revoke", "0000000000a5", { erase: false });
      statuses.push((await w.call("revoke", await w.signed(w.viewer, text))).status);
    }
    expect(statuses.slice(0, 60).every((s) => s === 403)).toBe(true); // checked, then refused: not a signer
    expect(statuses[60]).toBe(429);
  });

  test("use takes only a proven, fresh, unreplayed request; each answer carries the ledger's HMAC", async () => {
    const w = await world();
    await w.issue("0000000000a6", HASH("e"), 5);
    const nonce = hex(16);
    const ok = await json(await w.useHash(HASH("e"), { nonce }));
    const expected = answerMac(SECRET, { nonce, status: "ok", key_id: "0000000000a6", quota: 5, used: 1, day: ok.day });
    expect(ok.mac).toBe(expected);
    const replay = await w.useHash(HASH("e"), { nonce });
    expect([replay.status, (await json(replay)).error.code]).toEqual([401, "bad_mac"]);
    expect((await w.useHash(HASH("e"), { secret: "x".repeat(64) })).status).toBe(401);
    expect((await w.useHash(HASH("e"), { ts: NOW - 31 })).status).toBe(401);
    expect((await w.useHash(HASH("e"), { body: { hash: HASH("e") } })).status).toBe(400);
    const unknown = await json(await w.useHash(HASH("f"), { nonce: "0".repeat(32) }));
    const blank = { nonce: "0".repeat(32), status: "unknown" as const, key_id: "", quota: 0, used: 0, day: "" };
    expect([unknown.error.code, unknown.mac]).toEqual(["unknown_key", answerMac(SECRET, blank)]);
    expect(w.store.db.query("SELECT count FROM usage").get()).toEqual({ count: 1 }); // refused requests never counted
  });

  test("the secret's setting: at least 32 characters, no space", () => {
    const base = { LEDGER_DATA_DIR: "/tmp/x", LEDGER_PRICE_SOURCE: "off" };
    expect(() => loadLedgerConfig({ ...base, LEDGER_KEYS_SECRET: "short" })).toThrow("LEDGER_KEYS_SECRET");
    expect(loadLedgerConfig({ ...base, LEDGER_KEYS_SECRET: SECRET }).keysSecret).toBe(SECRET);
    expect(loadLedgerConfig(base).keysSecret).toBeNull();
    const fromFile = loadLedgerConfig({ ...base, LEDGER_KEYS_SECRET_FILE: "/run/credentials/x" }, () => `${SECRET}\n`);
    expect(fromFile.keysSecret).toBe(SECRET);
  });
});
