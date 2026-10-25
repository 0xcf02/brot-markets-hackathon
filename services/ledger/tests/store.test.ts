/**
 * Purpose: the ledger service's files (Sprint 31; spec 1.0 §9.1), no cluster: a new file gets its domain's marks and
 *          meta; every domain's file is refused as another domain's, a payout ledger as another program's, the indexer's
 *          file and the referral ledger as any domain's, all left as they were; a read-only open of a missing file is
 *          refused; a snapshot opens as its domain; the nightly backup copies every domain file into the day's folder
 *          once, each checked by `PRAGMA integrity_check` under a temporary name before it is renamed (mode 0600, no
 *          temporary left), names a foreign file instead of copying it, keeps the last 14 day folders with today's,
 *          publishes each record log's head, and fails naming a log whose published head no longer holds.
 * Version: 0.1.0 (the fix round)
 * Sprint:  31 (the ledger service)
 */
import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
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
    for (const day of ["2027-01-18", "2027-01-19"]) mkdirSync(join(backups, day), { recursive: true });
    for (const { file, spec } of DOMAIN_FILES.slice(0, 2)) openDomain(join(data, file), spec).close();
    openStore(join(data, "sponsors.sqlite")).close(); // the indexer's file where the sponsor ledger should be
    const bd = openDomain(join(data, "bd.sqlite"), BD);
    bd.db.run("INSERT INTO records VALUES (1, 'link', 's', 'm', 'k', 'sig', 1, ?, ?)", [
      "0".repeat(64),
      "a".repeat(64),
    ]);
    bd.close();
    const now = new Date("2027-02-01T03:30:00Z");
    const first = backupAll(data, backups, now);
    expect(first.copied.sort()).toEqual(["bd.sqlite", "prices.sqlite"]);
    expect(first.refused).toEqual([{ file: "sponsors.sqlite", error: "LedgerRefused" }]);
    expect([first.removed, first.heads, first.headsBroken]).toEqual([
      ["2027-01-18"],
      { bd: { seq: 1, hash: "a".repeat(64) } },
      [],
    ]);
    expect(backupAll(data, backups, now).kept.sort()).toEqual(["bd.sqlite", "prices.sqlite"]);
    expect(readdirSync(backups).sort()).toEqual(["2027-01-19", "2027-02-01"]); // 14 day folders with today's: the 19th stays
    const today = readdirSync(join(backups, "2027-02-01")).sort();
    expect(today).toEqual(["bd.sqlite", "prices.sqlite", "record-heads.json"]);
    for (const f of today) expect(statSync(join(backups, "2027-02-01", f)).mode & 0o777).toBe(0o600);
    expect(JSON.parse(readFileSync(join(backups, "2027-02-01", "record-heads.json"), "utf8")).heads.bd.seq).toBe(1);
    openDomain(join(backups, "2027-02-01", "bd.sqlite"), BD).close();
    const cut = openDomain(join(data, "bd.sqlite"), BD);
    cut.db.run("DELETE FROM records");
    cut.close();
    const next = backupAll(data, backups, new Date("2027-02-02T03:30:00Z"));
    expect([next.headsBroken, next.heads]).toEqual([["bd"], { bd: null }]);
  });
});
