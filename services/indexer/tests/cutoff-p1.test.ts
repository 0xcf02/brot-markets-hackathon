/**
 * Purpose: three checks of Sprint 46's fix round, no cluster. The Crumbs cutoff pinned to the file (db/cutoff.ts;
 *          diff audit M-2, coordinator L-5, red team L2): unset and never stamped pins nothing; the first cutoff after
 *          the newest stored resolution is stamped; a start or a rebuild whose environment names another cutoff, or
 *          none, is refused; a first cutoff at or before a stored resolution is refused. P-1's byte cross-checked
 *          against the live account (p1-check.ts; red team L1): a live byte 765 that differs from the rebuilt one is
 *          named, a matching one and a kind that reads no feed are not. The pending fees' bare catch (admin/
 *          pending.ts; diff audit L-2): a stored reason no variant names is reported, never swallowed.
 * Version: 0.1.0
 * Sprint:  46 (lane qs, the fix round)
 */
import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ReaderKind, type Campaign } from "@brot/sdk/read";

import { pending } from "../src/admin/pending";
import { cutoffOf, stampCutoff } from "../src/db/cutoff";
import { openStore, StoreRefused } from "../src/db/store";
import { createIngest } from "../src/ingest";
import { p1Mismatches } from "../src/p1-check";
import { checkCutoffAgainst } from "../src/rebuild";
import { ADDR, noLive, opened, resolved, scripted, txOf } from "./fake-chain";
import { formatsChanged, rawTx, withData } from "./raw-events";
import { addCampaign, AT } from "./rows";

const C = ADDR(2);
const RESOLVED_AT = 1_800_000_000;

/** A file holding P-1's switch turned on, a price campaign opened after it, and its resolution. */
async function file(path = ":memory:") {
  const store = openStore(path);
  const txs = [
    rawTx("a", 5, [formatsChanged(true)]),
    txOf("b", 10, [opened(C, { kind: ReaderKind.PriceTouch })]),
    txOf("c", 11, [withData(resolved(C, 1n, 1), { resolvedAt: BigInt(RESOLVED_AT) })]),
  ];
  await createIngest(scripted({ txs }).rpc, store, { readLive: noLive }).refresh();
  return store;
}

describe("the Crumbs cutoff pinned to the file", () => {
  test("unset and never stamped pins nothing; a later environment may still set it", async () => {
    const store = await file();
    stampCutoff(store, null);
    expect(cutoffOf(store)).toBeNull();
    stampCutoff(store, RESOLVED_AT + 1);
    expect(cutoffOf(store)).toBe(RESOLVED_AT + 1);
    stampCutoff(store, RESOLVED_AT + 1);
  });

  test("an environment that disagrees with the stamp, or names none, is refused", async () => {
    const store = await file();
    stampCutoff(store, RESOLVED_AT + 1);
    expect(() => stampCutoff(store, RESOLVED_AT + 2)).toThrow(StoreRefused);
    expect(() => stampCutoff(store, null)).toThrow("set it to");
  });

  test("a first cutoff at or before a stored resolution would move a past result: refused", async () => {
    const store = await file();
    expect(() => stampCutoff(store, RESOLVED_AT)).toThrow("would move a past result");
    expect(() => stampCutoff(store, RESOLVED_AT - 1)).toThrow(StoreRefused);
    expect(cutoffOf(store)).toBeNull();
  });

  test("a rebuild checks its environment against the live file's stamp", async () => {
    const dir = mkdtempSync(join(tmpdir(), "brot-indexer-cutoff-"));
    try {
      const live = await file(join(dir, "live.sqlite"));
      stampCutoff(live, RESOLVED_AT + 1);
      live.close();
      expect(() => checkCutoffAgainst(join(dir, "live.sqlite"), RESOLVED_AT + 1)).not.toThrow();
      expect(() => checkCutoffAgainst(join(dir, "live.sqlite"), null)).toThrow("the environment unset");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("P-1's byte against the live account", () => {
  const live = (reserved: number, kind = ReaderKind.PriceTouch) =>
    new Map([[C, { kind, reserved: Uint8Array.from([reserved]) } as unknown as Campaign]]);

  test("a live byte that differs from the rebuilt one is named; a matching one is not", async () => {
    const store = await file();
    expect(p1Mismatches(store, live(0))).toEqual([{ address: C, opening: 1, live: 0, rebuilt: 1 }]);
    expect(p1Mismatches(store, live(1))).toEqual([]);
  });

  test("a kind that reads no feed, and an address the file does not hold, are left alone", async () => {
    const store = await file();
    expect(p1Mismatches(store, live(1, ReaderKind.SupplyAtMost))).toEqual([]);
    expect(p1Mismatches(store, new Map([[ADDR(7), { kind: 0, reserved: Uint8Array.from([1]) } as never]]))).toEqual([]);
  });
});

describe("the pending fees' catch", () => {
  test("a stored reason no variant names is reported and left out, never swallowed", () => {
    const store = openStore(":memory:");
    addCampaign(store, { address: AT(2), id: "51", status: "InReview", outcome: "Void", void_reason: "Bogus" });
    const refused: [string, string][] = [];
    const p = pending(store, "devnet", (campaign, error) => refused.push([campaign, error]));
    expect(p.campaigns).toEqual([]);
    expect(refused).toEqual([[AT(2), 'no VoidReason named "Bogus"']]);
  });
});
