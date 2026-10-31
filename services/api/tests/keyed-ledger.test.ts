/**
 * Purpose: the keyed API against the real ledger route on loopback (Sprint 38): a key the ledger issued answers, its
 *          revocation applies to the very next request (the bound is 0 s: the API caches nothing), the ledger counts
 *          each request against the key's quota, and the API fails closed when the ledger is off, stopped, slow, or
 *          answers anything but the exact shapes it writes (another status, a broken body, another key's id). The
 *          ledger receives the key's hash only, never the key. Filter: `bun test services/api -t "keyed API and the ledger"`.
 * Version: 0.1.0
 * Sprint:  38 (the open API with keys, built switched off)
 */
import { afterAll, describe, expect, test } from "bun:test";

import { issueKey, revokeKey } from "../../ledger/src/keys/book";
import type { KeyRequest } from "../../ledger/src/keys/request";
import { createKeyUseRoute } from "../../ledger/src/keys/routes";
import { KEYS } from "../../ledger/src/keys/schema";
import { openDomain } from "../../ledger/src/store";
import { keyHash } from "../src/keyed/key";
import { createKeyLedger } from "../src/keyed/ledger";
import { ID, KEY, keyedApi } from "./keyed-kit";

const NOW = 1_800_050_000;
const TEAM = "8dCZPE6AkzS3k6eWnJh8MgGrDCbsYBqXukvXKPejqzmm";
const keys = openDomain(":memory:", KEYS);
const seen: string[] = [];
const use = createKeyUseRoute({ store: keys, now: () => NOW });
const ledger = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(request) {
    seen.push(await request.clone().text());
    return use(request, new URL(request.url));
  },
});
let fake: (r: Request) => Response | Promise<Response> = () => new Response("{}");
const odd = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (r) => fake(r) });
afterAll(() => {
  ledger.stop(true);
  odd.stop(true);
});

const act = (purpose: KeyRequest["purpose"], subject: string, payload: unknown): KeyRequest => ({
  ...{ purpose, wallet: TEAM, subject, payload, issuedAt: NOW, nonce: crypto.randomUUID().replaceAll("-", "") },
});
const base = `http://127.0.0.1:${ledger.port}`;

describe("keyed API and the ledger", () => {
  test("an issued key answers; its revocation applies to the next request; the quota is the ledger's", async () => {
    issueKey(
      keys,
      act("keys.issue", ID("a"), { hash: keyHash(KEY("a")), label: "Bot", contact: null, quota_daily: 3 }),
      NOW,
    );
    const api = keyedApi({ ledger: createKeyLedger(base) }, NOW * 1_000);
    const first = await api("/api/v1/keyed/pools", { key: KEY("a") });
    expect([first.status, first.headers.get("x-brot-quota-used")]).toEqual([200, "1"]);
    expect(seen.at(-1)).toBe(JSON.stringify({ hash: keyHash(KEY("a")) }));
    expect(seen.join("")).not.toContain(KEY("a"));
    expect((await api("/api/v1/keyed/pools", { key: KEY("a") })).status).toBe(200);
    revokeKey(keys, act("keys.revoke", ID("a"), { erase: false }), NOW);
    const after = await api("/api/v1/keyed/pools", { key: KEY("a") });
    expect([after.status, ((await after.json()) as { error: { code: string } }).error.code]).toEqual([
      401,
      "invalid_key",
    ]);
    issueKey(
      keys,
      act("keys.issue", ID("b"), { hash: keyHash(KEY("b")), label: "Bot B", contact: null, quota_daily: 1 }),
      NOW,
    );
    expect((await api("/api/v1/keyed/pools", { key: KEY("b") })).status).toBe(200);
    expect((await api("/api/v1/keyed/pools", { key: KEY("b") })).status).toBe(429);
  });

  test("fails closed: no ledger, a stopped one, a slow one, and any answer not of the ledger's shapes", async () => {
    const lookup = (b: string | null, timeoutMs?: number) =>
      createKeyLedger(b, { timeoutMs })(keyHash(KEY("c")), ID("c"));
    expect(await lookup(null)).toEqual({ ok: false, reason: "unavailable" });
    expect(await lookup("http://127.0.0.1:9")).toEqual({ ok: false, reason: "unavailable" });
    const oddBase = `http://127.0.0.1:${odd.port}`;
    const answers: (() => Response | Promise<Response>)[] = [
      () => new Response("not json", { status: 200 }),
      () => Response.json({ ok: true, key_id: ID("d"), quota_daily: 5, used: 1, day: "2027-01-15" }),
      () => Response.json({ ok: true, key_id: ID("c"), quota_daily: "5", used: 1, day: "2027-01-15" }),
      () => Response.json({ error: { code: "unknown_key" } }, { status: 500 }),
      () => Response.json({ error: { code: "quota_exhausted" } }, { status: 429 }),
      () => new Response("x".repeat(5_000), { status: 200 }),
      async () => (
        await Bun.sleep(200),
        Response.json({ ok: true, key_id: ID("c"), quota_daily: 5, used: 1, day: "2027-01-15" })
      ),
    ];
    for (const answer of answers) {
      fake = answer;
      expect(await lookup(oddBase, 100)).toEqual({ ok: false, reason: "unavailable" });
    }
    fake = () => Response.json({ ok: true, key_id: ID("c"), quota_daily: 5, used: 1, day: "2027-01-15" });
    expect(await lookup(oddBase)).toEqual({ ok: true, keyId: ID("c"), quota: 5, used: 1, day: "2027-01-15" });
    fake = () => Response.json({ error: { code: "unknown_key", message: "x" } }, { status: 401 });
    expect(await lookup(oddBase)).toEqual({ ok: false, reason: "unknown" });
  });
});
