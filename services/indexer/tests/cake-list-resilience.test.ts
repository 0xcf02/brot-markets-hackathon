/**
 * Purpose: kind 19's names on the indexer's lists stay cheap and local (Sprint 49's fix round, lane qs; red team M1,
 *          M2 and L3; src/api/cake-names.ts, cake-cache.ts): one stored `CakeCreated` that no longer decodes gives
 *          `cake: null` and `house_demo: null` on its own item, never a 500 for the page (the openings, a wallet's
 *          rows, the closed list), and is reported once per opening, not once per request; a list item decodes that one
 *          event (never its Cake's whole generation), and a second read of the same opening runs no hash and no scan
 *          (queries counted, not time), from a cache bounded per store; and the openings route says `house_demo`.
 * Version: 0.1.0
 * Sprint:  49 (lane qs, the fix round)
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SubjectSource } from "@brot/sdk/read";

import { cakeUnreadableAlert, createAlerter } from "../src/alerts";
import { boundedMap } from "../src/api/cake-cache";
import * as Names from "../src/api/cake-names";
import { handle } from "../src/api/routes";
import { born, C, C0, CAKE, duel, f2, get, indexed, POOL_A } from "./cake-born";
import * as K from "./cake-chain";
import { B1, OTHER, won } from "./cake-won";

const itemOf = (body: Record<string, any>, at: string) =>
  body.items.find((i: { campaign: string }) => i.campaign === at);
const ROW = { kind: "CakeAnswer", metric_account: CAKE, address: C, opening: 1 };

describe("a Cake event the indexer cannot decode", () => {
  test("nulls its own item on every list, answers 200, and is reported once per opening", async () => {
    const store = await indexed([...won(born(duel)), ...OTHER]);
    store.db.run("UPDATE events SET raw = '1111' WHERE name = 'CakeCreated'");
    // The alerter's own 15-minute window is off (dedupeMs 0): only the once-per-opening rule keeps the line to one.
    const lines: string[] = [];
    const alerter = createAlerter({ emit: (line) => void lines.push(line), now: () => 0, dedupeMs: 0 });
    const onCakeUnreadable = cakeUnreadableAlert(alerter);
    const call = (path: string) =>
      handle(store, new Request(`http://127.0.0.1:4201${path}`), { corsOrigin: "*", onCakeUnreadable });
    for (let pass = 0; pass < 2; pass++) {
      for (const path of ["/api/v1/openings", `/api/v1/wallets/${B1}/entries`, "/api/v1/closed-campaigns"]) {
        const answer = call(path);
        expect([path, answer.status]).toEqual([path, 200]);
        const body = (await answer.json()) as Record<string, any>;
        expect(itemOf(body, C)).toMatchObject({ house_demo: null, cake: null });
        expect(itemOf(body, C0)).toMatchObject({ house_demo: false, cake: null });
      }
    }
    expect(lines).toHaveLength(1);
    const line = JSON.parse(lines[0]!);
    expect(line).toMatchObject({ event: "alert", kind: "cake_unreadable", key: `${C}:1`, transports: "journal" });
    expect(line).toMatchObject({ campaign: C, opening: 1, cake: CAKE, error: "Error" });
    // It names where and the error's name, never its message or the stored bytes.
    expect(Object.keys(line).sort()).toEqual(
      ["cake", "campaign", "error", "event", "key", "kind", "opening", "transports", "ts"].sort(),
    );
    // With no report wired in, the same answers still come.
    expect(handle(store, new Request("http://127.0.0.1:4201/api/v1/openings"), { corsOrigin: "*" }).status).toBe(200);
  });

  test("the alert has its runbook: who acts, how and by when, in the index", () => {
    const dir = join(import.meta.dir, "../../../deploy/vps/runbooks");
    const text = readFileSync(join(dir, "cake-unreadable.md"), "utf8");
    for (const section of ["**Alert:**", "**Who acts.**", "**How.**", "**By when.**"]) expect(text).toContain(section);
    expect(text).toContain("`cake_unreadable`");
    expect(readFileSync(join(dir, "README.md"), "utf8")).toContain("(cake-unreadable.md)");
  });
});

describe("a list item's cost", () => {
  const spied = (store: Awaited<ReturnType<typeof indexed>>) => {
    const sqls: string[] = [];
    const db = new Proxy(store.db, {
      get(target, key) {
        if (key === "query") return (sql: string) => (sqls.push(sql), target.query(sql));
        const value = Reflect.get(target, key);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    return { sqls, store: { ...store, db } as typeof store };
  };

  test("one event decoded, never the generation; a second read reads no kept bytes and scans no opening", async () => {
    const recorded = K.cakeRecorded(CAKE, C, 1n, 0, [
      { i: 0, value: 1n, time: K.OPENS },
      { i: 1, value: 2n, time: K.OPENS },
    ]);
    const base = await indexed([born(duel), K.txWith("r", 11, [recorded], [CAKE, C])]);
    const { sqls, store } = spied(base);
    const first = Names.cakeItemFields(store, ROW);
    expect(first.cake).toMatchObject({ format: "Duel", order_desc: true });
    expect(sqls.filter((s) => /name IN/.test(s))).toEqual([]);
    expect(sqls.filter((s) => /cake_contents/.test(s))).not.toEqual([]);
    sqls.length = 0;
    expect(Names.cakeItemFields(store, ROW)).toEqual(first);
    expect(sqls.filter((s) => /cake_contents|CampaignOpened/.test(s))).toEqual([]);
    expect(sqls.length).toBeLessThanOrEqual(1);
  });

  test("the cache is per store: the same signatures in another file never mix their names", async () => {
    const a = await indexed([born(duel)]);
    const b = await indexed([born(f2(SubjectSource.StakePoolYield, [POOL_A], 250n))]);
    expect(Names.cakeItemFields(a, ROW).cake?.format).toBe("Duel");
    expect(Names.cakeItemFields(b, ROW).cake?.format).toBe("OverUnder");
    expect(Names.cakeItemFields(a, ROW).cake?.format).toBe("Duel");
  });

  test("a lagging file is never cached as unknown: the names appear once the CakeCreated lands", async () => {
    const store = await indexed([born(duel)]);
    const where = "name = 'CakeCreated'";
    const kept = store.db.query(`SELECT * FROM events WHERE ${where}`).all() as Record<string, unknown>[];
    store.db.run(`DELETE FROM events WHERE ${where}`);
    expect(Names.cakeItemFields(store, ROW)).toEqual({ house_demo: null, cake: null });
    for (const row of kept) {
      const columns = Object.keys(row);
      const marks = columns.map(() => "?").join(", ");
      const insert = `INSERT INTO events (${columns.join(", ")}) VALUES (${marks})`;
      store.db.query(insert).run(...(Object.values(row) as never[]));
    }
    expect(Names.cakeItemFields(store, ROW).cake).toMatchObject({ format: "Duel" });
  });

  test("the bounded map drops its oldest entry past its size", () => {
    const map = boundedMap<number>(3);
    for (const [i, key] of ["a", "b", "c", "d"].entries()) map.set(key, i);
    expect([map.size, map.get("a"), map.get("b"), map.get("d")]).toEqual([3, undefined, 1, 3]);
    map.set("b", 9); // an update never evicts
    expect([map.size, map.get("b"), map.get("c")]).toEqual([3, 9, 2]);
  });
});

describe("the openings route's house_demo", () => {
  test("true for a demonstration, false for another, false on another kind, null when the file cannot tell", async () => {
    for (const [flags, demo] of [
      [1, true],
      [0, false],
    ] as const) {
      const store = await indexed([born(duel, { flags })]);
      const item = itemOf(await get(store, "/api/v1/openings"), C);
      expect(item).toMatchObject({ house_demo: demo, cake: { format: "Duel" } });
    }
    const lost = K.txWith("a", 10, [K.openedCake(C, CAKE)], [CAKE, C]);
    const other = await indexed([lost, ...OTHER]);
    const body = await get(other, "/api/v1/openings");
    expect([itemOf(body, C).house_demo, itemOf(body, C0).house_demo]).toEqual([null, false]);
  });
});
