/**
 * Purpose: the icon service's fetch rules against a scripted host on loopback (Sprint 43 §7.2, item 3): a name that
 *          resolves to any refused address is never connected to, an IP literal is judged as itself, the connection
 *          goes to the checked address, the body is cut while reading past its cap (or at once by its declared length),
 *          a slow head or body times out, and redirects are followed at most twice, each checked again (a scheme, a
 *          private host); then the pipeline from metadata JSON to a sniffed raster picture, and its refusals.
 *          Filter: `bun test services/icons -t "icon fetch"`.
 * Version: 0.1.0
 * Sprint:  43 (the token beside its ticker)
 */
import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { fetchIcon, MAX_IMAGE, MAX_JSON } from "../src/fetch-icon";
import { guardedGet, IconRefused } from "../src/guarded-get";
import { PUBLIC, scriptedHost, towards, type Host } from "./kit";

const PNG = new Uint8Array(readFileSync(new URL("./images/orange.png", import.meta.url)));
const NO_GW = { ipfs: null, arweave: null };
let host: Host | null = null;
afterEach(async () => {
  await host?.close();
  host = null;
});

async function reason(run: Promise<unknown>): Promise<string> {
  try {
    await run;
    return "read";
  } catch (error) {
    if (error instanceof IconRefused) return error.reason;
    throw error;
  }
}

describe("icon fetch", () => {
  test("a name with any refused address is never connected to; a public one is, at the checked address", async () => {
    host = await scriptedHost({ "/a.json": { chunks: ["{}"] } });
    const deps = towards(host, {
      "inside.example": ["10.0.0.7"],
      "mixed.example": [PUBLIC, "127.0.0.1"],
      "rebind.example": ["::ffff:169.254.169.254"],
      "ok.example": [PUBLIC],
    });
    for (const name of ["inside.example", "mixed.example", "rebind.example"])
      expect(await reason(guardedGet(new URL(`https://${name}/a.json`), 100, deps))).toBe("private_address");
    expect(await reason(guardedGet(new URL("https://nowhere.example/a.json"), 100, deps))).toBe("unresolved");
    expect(await reason(guardedGet(new URL("https://127.0.0.1/a.json"), 100, deps))).toBe("private_address");
    expect(await reason(guardedGet(new URL("https://[::1]/a.json"), 100, deps))).toBe("private_address");
    expect(deps.opened).toEqual([]);
    const got = await guardedGet(new URL("https://ok.example/a.json"), 100, deps);
    expect([got.status, new TextDecoder().decode(got.body)]).toEqual([200, "{}"]);
    expect(deps.opened).toEqual([`${PUBLIC} ok.example`]);
  });

  test("the body is cut past its cap, by its declared length or while reading", async () => {
    host = await scriptedHost({
      "/declared": { headers: { "content-length": "11" }, chunks: ["01234567890"] },
      "/streamed": { chunks: ["0123", "4567", "89"] },
    });
    const deps = towards(host, { "h.example": [PUBLIC] });
    expect(await reason(guardedGet(new URL("https://h.example/declared"), 10, deps))).toBe("too_large");
    expect(await reason(guardedGet(new URL("https://h.example/streamed"), 9, deps))).toBe("too_large");
    expect((await guardedGet(new URL("https://h.example/streamed"), 10, deps)).body.length).toBe(10);
  });

  test("a slow head and a slow body time out", async () => {
    host = await scriptedHost({ "/slow-head": { delayMs: 400 }, "/slow-body": { bodyDelayMs: 600, chunks: ["x"] } });
    const deps = towards(host, { "h.example": [PUBLIC] }, { headMs: 200, totalMs: 400 });
    expect(await reason(guardedGet(new URL("https://h.example/slow-head"), 10, deps))).toBe("timeout");
    expect(await reason(guardedGet(new URL("https://h.example/slow-body"), 10, deps))).toBe("timeout");
  });

  test("from metadata JSON to a raster picture, through two redirects", async () => {
    host = await scriptedHost({
      "/meta.json": { status: 302, headers: { location: "/meta2.json" } },
      "/meta2.json": { chunks: [JSON.stringify({ name: "T", image: "https://img.example/i.png" })] },
      "/i.png": { status: 301, headers: { location: "https://img.example/real.png" } },
      "/real.png": { headers: { "content-type": "text/html" }, chunks: [PNG] },
    });
    const get = towards(host, { "meta.example": [PUBLIC], "img.example": [PUBLIC] });
    const icon = await fetchIcon("https://meta.example/meta.json", { gateways: NO_GW, get });
    expect(icon.type).toBe("image/png"); // by its bytes, not by the host's content-type
    expect(icon.bytes).toEqual(PNG);
  });

  test("redirects: at most two, each checked again for its scheme and its address", async () => {
    host = await scriptedHost({
      "/r1": { status: 302, headers: { location: "/r2" } },
      "/r2": { status: 302, headers: { location: "/r3" } },
      "/r3": { status: 302, headers: { location: "/end" } },
      "/to-http": { status: 302, headers: { location: "http://h.example/end" } },
      "/to-inside": { status: 307, headers: { location: "https://inside.example/end" } },
      "/end": { chunks: ["{}"] },
    });
    const get = towards(host, { "h.example": [PUBLIC], "inside.example": ["192.168.1.1"] });
    const deps = { gateways: NO_GW, get };
    expect(await reason(fetchIcon("https://h.example/r1", deps))).toBe("too_many_redirects");
    expect(await reason(fetchIcon("https://h.example/to-http", deps))).toBe("bad_uri");
    expect(await reason(fetchIcon("https://h.example/to-inside", deps))).toBe("private_address");
    expect(host.hits).not.toContain("/end");
  });

  test("bad JSON, no image field, an SVG, a status other than 200, an oversized document: no icon", async () => {
    const big = "x".repeat(MAX_JSON + 1);
    host = await scriptedHost({
      "/bad.json": { chunks: ["{not json"] },
      "/list.json": { chunks: ["[1,2]"] },
      "/noimg.json": { chunks: ['{"name":"T"}'] },
      "/svg.json": { chunks: ['{"image":"https://h.example/i.svg"}'] },
      "/i.svg": { chunks: ['<svg xmlns="http://www.w3.org/2000/svg"></svg>'] },
      "/gone.json": { status: 404, chunks: ["{}"] },
      "/big.json": { chunks: [big] },
      "/huge.json": { chunks: ['{"image":"https://h.example/huge.png"}'] },
      "/huge.png": { chunks: [PNG, new Uint8Array(MAX_IMAGE)] },
      "/ftp.json": { chunks: ['{"image":"ftp://h.example/i.png"}'] },
    });
    const deps = { gateways: NO_GW, get: towards(host, { "h.example": [PUBLIC] }) };
    const cases: [string, string][] = [
      ["/bad.json", "bad_json"],
      ["/list.json", "no_image"],
      ["/noimg.json", "no_image"],
      ["/svg.json", "not_raster"],
      ["/gone.json", "http_status"],
      ["/big.json", "too_large"],
      ["/huge.json", "too_large"],
      ["/ftp.json", "bad_uri"],
    ];
    for (const [path, want] of cases)
      expect([path, await reason(fetchIcon(`https://h.example${path}`, deps))]).toEqual([path, want]);
    expect(await reason(fetchIcon("http://h.example/bad.json", deps))).toBe("bad_uri");
  });

  test("one fetch has one budget and three redirects in all, the JSON's and the picture's together", async () => {
    host = await scriptedHost({
      "/m1": { status: 302, headers: { location: "/m2" } },
      "/m2": { status: 302, headers: { location: "/meta.json" } },
      "/meta.json": { chunks: ['{"image":"https://h.example/i1"}'] },
      "/i1": { status: 302, headers: { location: "/i2" } },
      "/i2": { status: 302, headers: { location: "/real.png" } },
      "/real.png": { chunks: [PNG] },
      "/slow1": { delayMs: 150, status: 302, headers: { location: "/slow2" } },
      "/slow2": { delayMs: 150, status: 302, headers: { location: "/meta.json" } },
    });
    const get = towards(host, { "h.example": [PUBLIC] });
    // two and two are each within a GET's own cap, but four in one fetch is over three (the security review, M1)
    expect(await reason(fetchIcon("https://h.example/m1", { gateways: NO_GW, get }))).toBe("too_many_redirects");
    expect(host.hits).not.toContain("/real.png");
    // each answer within its own limits, the whole fetch over its budget
    const slow = { gateways: NO_GW, get, budgetMs: 250 };
    expect(await reason(fetchIcon("https://h.example/slow1", slow))).toBe("timeout");
  });
});
