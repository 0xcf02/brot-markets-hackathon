/**
 * Purpose: what the Cake route and the closed list add for the site (Sprint 48, lane qs; Sprint 47's open items), on
 *          the indexer's fake chain: the creating `cake_create` kept beside its `CakeCreated` gives each subject's duel
 *          group, `order_desc`, F2's line in its unit (bps of a rate, lamports of pool sizes) and a pool question's
 *          epochs, still served once the Cake is released (a closed duel is named); bytes that do not rebuild the
 *          event's content hash, or none kept, serve `null`; `cake_create`'s discriminator and argument layout are the
 *          Codama client's; the kept instructions' table is additive (an older schema-5 file gains it at a writable
 *          open, a reader of one without it finds none); and a closed kind 19 house demonstration's item says
 *          `house_demo`, every other `false`, and `null` a kind 19 opening whose `CakeCreated` the file lacks.
 * Version: 0.2.1 (Sprint 49: the opening's kit moved to ./cake-born.ts; 0.2.0, Sprint 48's fix round: `house_demo`
 *          null when the indexer cannot tell; 0.1.0)
 * Sprint:  48 (lane qs); 49
 */
import { describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { SettleMode, SubjectSource } from "@brot/sdk/read";

import { CAKE_CREATE_DISCRIMINATOR } from "../../../packages/sdk/src/idl/generated/instructions";
import { CAKE_CREATE, storedCakeCreate } from "../src/cake-content";
import { openStore } from "../src/db/store";
import { born, C, C0, CAKE, duel, f2, get, indexed, POOL_A, POOL_B, toTheClose } from "./cake-born";
import * as K from "./cake-chain";
import { closed, finalized, opened, resolved, txOf } from "./fake-chain";

const NOTHING = { order_desc: null, line: null, epochs: null };

describe("the Cake route's content, from the creating cake_create", () => {
  test("a duel's groups and order_desc, no line, no epochs; still served once the Cake is released", async () => {
    const store = await indexed(toTheClose(born(duel)));
    const body = await get(store, `/api/v1/campaigns/${C}/cake?opening=1`);
    expect([body.released, body.subjects.map((s: { group: number }) => s.group)]).toEqual([true, [0, 1]]);
    expect(body).toMatchObject({ order_desc: true, line: null, epochs: null });
    const kept = store.db.query("SELECT cake, ix_index FROM cake_contents").all();
    expect(kept).toEqual([{ cake: CAKE, ix_index: 0 }]);
  });

  test("F2's line in its unit (bps of a yield, lamports of pool sizes) and the pool question's epochs", async () => {
    const yieldBody = await get(
      await indexed([born(f2(SubjectSource.StakePoolYield, [POOL_A], 250n))]),
      `/api/v1/campaigns/${C}/cake`,
    );
    expect(yieldBody).toMatchObject({ order_desc: false, line: { value: "250", unit: "bps" } });
    expect([yieldBody.epochs, yieldBody.subjects[0].group]).toEqual([{ start: "700", end: "702" }, 0]);
    const sizes = f2(SubjectSource.StakePoolSize, [POOL_A, POOL_B], -5_000_000_000n);
    const sizesBody = await get(await indexed([born(sizes)]), `/api/v1/campaigns/${C}/cake`);
    expect(sizesBody.line).toEqual({ value: "-5000000000", unit: "lamports" });
  });

  test("bytes that do not rebuild the content hash, or none kept, serve null; the layout is Codama's", async () => {
    for (const tx of [born(duel, { tamper: true }), born(duel, { kept: false })]) {
      const body = await get(await indexed([tx]), `/api/v1/campaigns/${C}/cake`);
      expect(body).toMatchObject(NOTHING);
      expect(body.subjects.map((s: { group: number | null }) => s.group)).toEqual([null, null]);
    }
    expect(CAKE_CREATE).toBe(CAKE_CREATE_DISCRIMINATOR);
  });
});

describe("the kept instructions' table is additive", () => {
  test("a schema-5 file without it gains it at a writable open; a reader of one without it finds none", () => {
    const path = join(mkdtempSync(join(tmpdir(), "brot-cake-contents-")), "old.sqlite");
    openStore(path).close();
    const raw = new Database(path);
    raw.exec("DROP TABLE cake_contents");
    raw.close();
    const reader = openStore(path, { readonly: true });
    expect(storedCakeCreate(reader.db, "sig", 0)).toBeNull();
    reader.close();
    const writer = openStore(path);
    writer.db.run("INSERT INTO cake_contents VALUES ('sig', 0, 'cake', 'data')");
    expect(storedCakeCreate(writer.db, "sig", 0)).toBe("data");
    writer.close();
    rmSync(dirname(path), { recursive: true, force: true });
  });
});

describe("the closed list's house_demo", () => {
  test("true for a closed kind 19 house demonstration, false for any other kind 19 or kind", async () => {
    const other = [
      txOf("e", 20, [opened(C0)]),
      txOf("f", 21, [resolved(C0, 1n, 1), finalized(C0, 2n, SettleMode.Refund), closed(C0, 3n)]),
    ];
    for (const [flags, demo] of [
      [1, true],
      [0, false],
    ] as const) {
      const store = await indexed([...toTheClose(born(duel, { flags })), ...other]);
      const body = await get(store, "/api/v1/closed-campaigns");
      const of = (at: string) => body.items.find((i: { campaign: string }) => i.campaign === at)?.house_demo;
      expect([of(C), of(C0)]).toEqual([demo, false]);
    }
  });

  test("null for a closed kind 19 opening whose CakeCreated the file lacks: the indexer cannot tell", async () => {
    const lost = K.txWith("a", 10, [K.openedCake(C, CAKE)], [CAKE, C]);
    const body = await get(await indexed(toTheClose(lost)), `/api/v1/closed-campaigns?campaign=${C}`);
    expect(body.items.map((i: { house_demo: boolean | null }) => i.house_demo)).toEqual([null]);
  });
});
