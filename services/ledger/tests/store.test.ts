/**
 * Purpose: the ledger service's files (Sprint 31; spec 1.0 §9.1), no cluster: a new file gets its domain's marks and
 *          meta; every domain's file is refused as another domain's, a payout ledger as another program's, the indexer's
 *          file and the referral ledger as any domain's, all left as they were; a read-only open of a missing file is
 *          refused; a snapshot opens as its domain; the nightly backup copies every domain file into the day's folder
 *          once, names a foreign file instead of copying it, and removes the days past its keep.
 * Version: 0.0.1
 * Sprint:  31 (the ledger service)
 */
import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openStore } from "../../indexer/src/db/store";
import { openLedger } from "../../indexer/src/referral/ledger";
import { backupAll } from "../src/backup";
import { BD, DOMAIN_FILES, payoutDomain, PRICES, SPONSORS } from "../src/domains";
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

  test("a snapshot opens as its domain; the backup copies each file once, names a foreign one, prunes old days", () => {
    snapshotDomain(at("prices.sqlite"), at("prices-copy.sqlite"), PRICES);
    openDomain(at("prices-copy.sqlite"), PRICES).close();
    const data = join(dir, "data");
    const backups = join(dir, "backups");
    mkdirSync(data);
    mkdirSync(join(backups, "2027-01-01"), { recursive: true });
    for (const { file, spec } of DOMAIN_FILES.slice(0, 2)) openDomain(join(data, file), spec).close();
    openStore(join(data, "sponsors.sqlite")).close(); // the indexer's file where the sponsor ledger should be
    const now = new Date("2027-02-01T03:30:00Z");
    const first = backupAll(data, backups, now, 14);
    expect(first.copied.sort()).toEqual(["bd.sqlite", "prices.sqlite"]);
    expect(first.refused).toEqual([{ file: "sponsors.sqlite", error: "LedgerRefused" }]);
    expect(first.removed).toEqual(["2027-01-01"]);
    expect(backupAll(data, backups, now, 14).kept.sort()).toEqual(["bd.sqlite", "prices.sqlite"]);
    expect(readdirSync(backups)).toEqual(["2027-02-01"]);
    expect(existsSync(join(backups, "2027-02-01", "prices.sqlite"))).toBe(true);
    openDomain(join(backups, "2027-02-01", "bd.sqlite"), BD).close();
  });
});
