/**
 * Purpose: the keyed API against the real ledger route on loopback (Sprint 38): a key the ledger issued answers, its
 *          revocation applies to the very next request (the bound is 0 s: the API caches nothing), the ledger counts
 *          each request against the key's quota, and the API fails closed when the ledger is off, stopped, slow, or
 *          answers anything but the exact shapes it writes. Since the fix round both ends prove themselves with a
 *          secret made at run time, which never travels: the ledger receives the key's hash, a time, a nonce and an
 *          HMAC, never the key or the secret; an answer without the ledger's HMAC, with another secret's, or replayed
 *          from another request (a squatter on the port) is refused; and the two services' HMAC strings agree.
 *          Filter: `bun test services/api -t "keyed API and the ledger"`.
 * Version: 0.2.0 (the fix round: the HMAC both ways)
 * Sprint:  38 (the open API with keys, built switched off)
 */
import { afterAll, describe, expect, test } from "bun:test";
import { randomBytes } from "node:crypto";

import { issueKey, revokeKey } from "../../ledger/src/keys/book";
import * as ledgerMac from "../../ledger/src/keys/mac";
import type { KeyRequest } from "../../ledger/src/keys/request";
import { createKeyUseRoute } from "../../ledger/src/keys/routes";
import { KEYS } from "../../ledger/src/keys/schema";
import { openDomain } from "../../ledger/src/store";
import { keyHash } from "../src/keyed/key";
import { createKeyLedger } from "../src/keyed/ledger";
import * as apiMac from "../src/keyed/mac";
import { ID, KEY, keyedApi } from "./keyed-kit";

const NOW = 1_800_050_000;
const SECRET = randomBytes(32).toString("hex"); // made at run time, never a real one
const TEAM = "8dCZPE6AkzS3k6eWnJh8MgGrDCbsYBqXukvXKPejqzmm";
const keys = openDomain(":memory:", KEYS);
const seen: string[] = [];
const use = createKeyUseRoute({ store: keys, now: () => NOW }, SECRET);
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
  ...{ purpose, wallet: TEAM, cluster: "devnet", subject, payload, issuedAt: NOW },
  nonce: crypto.randomUUID().replaceAll("-", ""),
});
const base = `http://127.0.0.1:${ledger.port}`;
const OK = { ok: true, key_id: ID("c"), quota_daily: 5, used: 1, day: "2027-01-15" };
const signedOk = async (r: Request, secret = SECRET) => {
  const { nonce } = (await r.json()) as { nonce: string };
  const mac = ledgerMac.answerMac(secret, { nonce, status: "ok", key_id: ID("c"), quota: 5, used: 1, day: OK.day });
  return Response.json({ ...OK, mac });
};

describe("keyed API and the ledger", () => {
  test("an issued key answers; its revocation applies to the next request; the quota is the ledger's", async () => {
    const issue = (c: string, quota: number) =>
      issueKey(
        keys,
        act("keys.issue", ID(c), { hash: keyHash(KEY(c)), label: "Bot", contact: null, quota_daily: quota }),
        NOW,
      );
    issue("a", 3);
    const api = keyedApi({ ledger: createKeyLedger(base, SECRET, { now: () => NOW }) }, NOW * 1_000);
    const first = await api("/api/v1/keyed/pools", { key: KEY("a") });
    expect([first.status, first.headers.get("x-brot-quota-used")]).toEqual([200, "1"]);
    const sent = JSON.parse(seen.at(-1)!) as Record<string, unknown>;
    expect(Object.keys(sent).sort()).toEqual(["hash", "mac", "nonce", "ts"]);
    expect(sent.hash).toBe(keyHash(KEY("a")));
    expect(seen.join("")).not.toContain(KEY("a"));
    expect(seen.join("")).not.toContain(SECRET);
    expect((await api("/api/v1/keyed/pools", { key: KEY("a") })).status).toBe(200);
    revokeKey(keys, act("keys.revoke", ID("a"), { erase: false }), NOW);
    const after = await api("/api/v1/keyed/pools", { key: KEY("a") });
    expect([after.status, ((await after.json()) as { error: { code: string } }).error.code]).toEqual([
      401,
      "invalid_key",
    ]);
    issue("b", 1);
    expect((await api("/api/v1/keyed/pools", { key: KEY("b") })).status).toBe(200);
    expect((await api("/api/v1/keyed/pools", { key: KEY("b") })).status).toBe(429);
    const wrong = keyedApi({ ledger: createKeyLedger(base, "w".repeat(64), { now: () => NOW }) }, NOW * 1_000);
    expect((await wrong("/api/v1/keyed/pools", { key: KEY("b"), peer: "198.51.100.9" })).status).toBe(503);
  });

  test("fails closed: no ledger, a stopped one, a slow one, an unproven answer, any other shape", async () => {
    const lookup = (b: string | null, timeoutMs?: number) =>
      createKeyLedger(b, SECRET, { timeoutMs })(keyHash(KEY("c")), ID("c"));
    expect(await lookup(null)).toEqual({ ok: false, reason: "unavailable" });
    expect(await lookup("http://127.0.0.1:9")).toEqual({ ok: false, reason: "unavailable" });
    const oddBase = `http://127.0.0.1:${odd.port}`;
    let recorded: Response | null = null;
    const answers: ((r: Request) => Response | Promise<Response>)[] = [
      () => new Response("not json", { status: 200 }),
      () => Response.json(OK), // a squatter's answer: no HMAC
      (r) => signedOk(r, "s".repeat(64)), // another secret's
      async (r) => ((recorded = await signedOk(r)), Response.json({ ...OK, used: 2, mac: "0".repeat(64) })),
      () => Response.json({ error: { code: "unknown_key" } }, { status: 401 }), // unproven unknown
      () => Response.json({ error: { code: "quota_exhausted" } }, { status: 429 }),
      () => new Response("x".repeat(5_000), { status: 200 }),
      async (r) => (await Bun.sleep(200), signedOk(r)),
    ];
    for (const answer of answers) {
      fake = answer;
      expect(await lookup(oddBase, 100)).toEqual({ ok: false, reason: "unavailable" });
    }
    fake = () => recorded!.clone() as unknown as Response; // a proven answer, replayed to a new request (another nonce)
    expect(await lookup(oddBase)).toEqual({ ok: false, reason: "unavailable" });
    fake = (r) => signedOk(r);
    expect(await lookup(oddBase)).toEqual({ ok: true, keyId: ID("c"), quota: 5, used: 1, day: OK.day });
  });

  test("the API's and the ledger's HMAC strings agree", () => {
    const hash = "a".repeat(64);
    expect(apiMac.requestMac(SECRET, NOW, "0".repeat(32), hash)).toBe(
      ledgerMac.requestMac(SECRET, NOW, "0".repeat(32), hash),
    );
    const a = {
      nonce: "1".repeat(32),
      status: "quota" as const,
      key_id: ID("e"),
      quota: 9,
      used: 9,
      day: "2027-01-15",
    };
    expect(apiMac.answerMac(SECRET, a)).toBe(ledgerMac.answerMac(SECRET, a));
  });
});
