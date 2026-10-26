/**
 * Purpose: the ledger service's files (Sprint 31; spec 1.0 §9.1), no cluster: a new file gets its domain's marks and
 *          meta; every domain's file is refused as another domain's, a payout ledger as another program's, the indexer's
 *          file and the referral ledger as any domain's, all left as they were; a read-only open of a missing file is
 *          refused; a snapshot opens as its domain, and never over a file. The nightly backup is backup.test.ts's.
 * Version: 0.1.1 (the second fix round: the backup's tests moved to backup.test.ts)
 * Sprint:  31 (the ledger service)
 */
import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openStore } from "../../indexer/src/db/store";
import { openLedger } from "../../indexer/src/referral/ledger";
import { BD, payoutDomain, PRICES, SPONSORS } from "../src/domains";
import { openDomain, snapshotDomain } from "../src/store";

const dir = mkdtempSync(join(tmpdir(), "brot-ledger-store-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const at = (name: string) => join(dir, name);

describe("the ledger service's files", () => {
  test("a new file gets its marks and meta, and opens again as itself only", () => {
    openDomain(at("prices.sqlite"), PRICES).close();
    const again = openDomain(at("prices.sqlite"), PRICES);
    expect(again.db.query("SELECT key, value FROM ledger_meta").all()).toEqual([{ key: "domain", value: "prices" }]);
    again.close();
    expect(() => openDomain(at("prices.sqlite"), BD)).toThrow("not a bd ledger");
    openDomain(at("payouts-bd.sqlite"), payoutDomain("bd")).close();
    expect(() => openDomain(at("payouts-bd.sqlite"), payoutDomain("seeder-rebate"))).toThrow(
      "this ledger's program is bd",
    );
    expect(() => openDomain(at("payouts-bd.sqlite"), SPONSORS)).toThrow("not a sponsors ledger");
    expect(() => openDomain(at("missing.sqlite"), PRICES, { readonly: true })).toThrow("no prices ledger");
  });

  test("the indexer's file and the referral ledger are refused, and refuse a domain file", () => {
    openStore(at("indexer.sqlite")).close();
    openLedger(at("referral.sqlite")).close();
    for (const file of ["indexer.sqlite", "referral.sqlite"])
      expect(() => openDomain(at(file), PRICES)).toThrow("not a prices ledger");
    expect(() => openStore(at("prices.sqlite"))).toThrow("another application's id");
    expect(() => openLedger(at("prices.sqlite"))).toThrow("not a referral ledger");
  });

  test("a snapshot opens as its domain", () => {
    snapshotDomain(at("prices.sqlite"), at("prices-copy.sqlite"), PRICES);
    openDomain(at("prices-copy.sqlite"), PRICES).close();
    expect(() => snapshotDomain(at("prices.sqlite"), at("prices-copy.sqlite"), PRICES)).toThrow("this one exists");
  });
});
