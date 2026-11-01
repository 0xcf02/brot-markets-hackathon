/**
 * Purpose: the keyed API switched off (Sprint 38): API_KEYS_ENABLED is on only when exactly `on`, and off, every keyed
 *          path answers every method byte for byte as an unknown path does (status, every header, body), with a key,
 *          a body or neither, in the handler and through a served port: never a 401 or anything a scanner could tell
 *          apart. The public routes answer as before (their own tests run untouched). Filter:
 *          `bun test services/api -t "keyed API off"`.
 * Version: 0.1.0
 * Sprint:  38 (the open API with keys, built switched off)
 */
import { afterAll, describe, expect, test } from "bun:test";

import { keysEnabled } from "../src/keyed/key";
import { createHandler } from "../src/routes";
import { KEY, OPEN, store } from "./keyed-kit";

const handle = createHandler(store, { corsOrigin: "*", cluster: "devnet" });
const KEYED = [
  "/api/v1/keyed",
  "/api/v1/keyed/",
  "/api/v1/keyed/campaigns",
  `/api/v1/keyed/campaigns/${OPEN}`,
  "/api/v1/keyed/pools?limit=5",
  "/api/v1/keyed/schedules",
  "/api/v1/keyed/results",
  "/api/v1/keyed/joins/prepare",
];
const UNKNOWN = "/api/v1/no-such-route";
const METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];
const VARIANTS: { headers: Record<string, string>; body?: string }[] = [
  { headers: {} },
  { headers: { authorization: `Bearer ${KEY("a")}` } },
  { headers: { authorization: "Bearer nonsense", "content-type": "application/json" }, body: '{"wallet":"x"}' },
];

/** Everything an answer says: status, every header (sorted), the body's bytes. */
async function whole(response: Response) {
  return {
    status: response.status,
    headers: [...response.headers].sort(),
    body: [...new Uint8Array(await response.arrayBuffer())],
  };
}
const request = (origin: string, path: string, method: string, v: (typeof VARIANTS)[number]) =>
  new Request(`${origin}${path}`, {
    method,
    headers: v.headers,
    body: method === "GET" || method === "HEAD" ? undefined : v.body,
  });

const served = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch: (r, s) => handle(r, s.requestIP(r)?.address ?? null),
});
afterAll(() => served.stop(true));

describe("keyed API off", () => {
  test("on only when API_KEYS_ENABLED is exactly on", () => {
    for (const value of [undefined, "", "off", "On", "ON", " on", "on ", "yes", "1", "true"])
      expect(keysEnabled({ API_KEYS_ENABLED: value })).toBe(false);
    expect(keysEnabled({ API_KEYS_ENABLED: "on" })).toBe(true);
    expect(keysEnabled({})).toBe(false);
  });

  test("every keyed path, every method, answers as an unknown path, byte for byte", async () => {
    let compared = 0;
    for (const method of METHODS)
      for (const v of VARIANTS) {
        const unknown = await whole(await handle(request("http://api.test", UNKNOWN, method, v), "203.0.113.7"));
        expect([404, 405]).toContain(unknown.status);
        for (const path of KEYED) {
          const keyed = await whole(await handle(request("http://api.test", path, method, v), "203.0.113.7"));
          expect(keyed).toEqual(unknown);
          compared += 1;
        }
      }
    expect(compared).toBe(METHODS.length * VARIANTS.length * KEYED.length);
    const get = await whole(await handle(new Request(`http://api.test${KEYED[2]}`), null));
    expect(get.status).toBe(404); // a GET: the ordinary unknown-route 404, never a 401
  });

  test("through a served port too (the date header aside)", async () => {
    const origin = `http://127.0.0.1:${served.port}`;
    for (const method of METHODS) {
      const unknown = await fetch(request(origin, UNKNOWN, method, VARIANTS[1]!));
      const keyed = await fetch(request(origin, "/api/v1/keyed/campaigns", method, VARIANTS[1]!));
      const strip = async (r: Response) => ({
        ...(await whole(r)),
        headers: [...r.headers].filter(([n]) => n !== "date").sort(),
      });
      expect(await strip(keyed)).toEqual(await strip(unknown));
    }
  });
});
