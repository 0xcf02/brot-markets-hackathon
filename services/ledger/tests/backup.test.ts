/**
 * Purpose: the ledger service's nightly backup (Sprint 31; the fix rounds), no cluster: every domain file copied into the
 *          day's folder once, each checked by `PRAGMA integrity_check` under a temporary name before it is renamed (mode
 *          0600, no temporary left); each record log verified whole and its head written to the day's file and to the
 *          journal, one line per log; a good backup marked (`backup-ok.json`) and only then the folders past the last 14
 *          days removed; a foreign file, a record row edited in place, or a log cut below the last good head: named,
 *          the backup not marked good and nothing removed; the last good backup's heads file gone: named, never thrown.
 * Version: 0.1.1 (the third fix round: the missing heads file; 0.1.0, moved from store.test.ts)
 * Sprint:  31 (the ledger service)
 */
import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateKeyPairSigner, getBase58Decoder, signBytes } from "@solana/kit";

import { openStore } from "../../indexer/src/db/store";
import { backupAll, GOOD_FILE } from "../src/backup";
import { BD, PRICES } from "../src/domains";
import { appendRecord, nextLink, recordText } from "../src/records";
import { openDomain } from "../src/store";

const dir = mkdtempSync(join(tmpdir(), "brot-ledger-backup-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const T = 1_800_000_000;
const day = (d: string) => new Date(`${d}T03:30:00Z`);

/** A data directory with the price ledger and a BD log of two records signed by a team key. */
async function dataDir(name: string) {
  const data = join(dir, name, "data");
  mkdirSync(data, { recursive: true });
  openDomain(join(data, "prices.sqlite"), PRICES).close();
  const bd = openDomain(join(data, "bd.sqlite"), BD);
  const team = await generateKeyPairSigner();
  for (const [i, subject] of ["link-1", "link-2"].entries()) {
    const message = recordText({ domain: "bd", kind: "link", subject, body: {}, at: T + i }, nextLink(bd));
    const signature = getBase58Decoder().decode(
      await signBytes(team.keyPair.privateKey, new TextEncoder().encode(message)),
    );
    await appendRecord(bd, "bd", { message, signer: team.address, signature }, { authorized: () => true, now: T + i });
  }
  bd.close();
  return { data, backups: join(dir, name, "backups") };
}

describe("the nightly backup", () => {
  test("a good backup: each file checked and renamed 0600, the heads on the journal, marked good, then pruned", async () => {
    const { data, backups } = await dataDir("good");
    for (const d of ["2027-01-18", "2027-01-19"]) mkdirSync(join(backups, d), { recursive: true });
    const journal: string[] = [];
    const first = await backupAll(data, backups, day("2027-02-01"), { journal: (l) => journal.push(l) });
    expect([first.good, first.copied.sort(), first.refused, first.chainsBroken]).toEqual([
      true,
      ["bd.sqlite", "prices.sqlite"],
      [],
      [],
    ]);
    expect(first.removed).toEqual(["2027-01-18"]); // 14 day folders with today's: the 19th stays
    const head = first.heads.bd!;
    expect(journal.map((l) => JSON.parse(l))).toEqual([
      { event: "ledger-record-head", day: "2027-02-01", domain: "bd", ...head },
    ]);
    const today = readdirSync(join(backups, "2027-02-01")).sort();
    expect(today).toEqual(["bd.sqlite", GOOD_FILE, "prices.sqlite", "record-heads.json"].sort());
    for (const f of today) expect(statSync(join(backups, "2027-02-01", f)).mode & 0o777).toBe(0o600);
    expect(JSON.parse(readFileSync(join(backups, "2027-02-01", "record-heads.json"), "utf8")).heads.bd).toEqual(head);
    openDomain(join(backups, "2027-02-01", "bd.sqlite"), BD).close();
    expect((await backupAll(data, backups, day("2027-02-01"), { journal: () => {} })).kept.sort()).toEqual([
      "bd.sqlite",
      "prices.sqlite",
    ]);
  });

  test("a foreign file, a row edited in place, a log cut below the last good head: named, never marked good", async () => {
    const { data, backups } = await dataDir("bad");
    mkdirSync(join(backups, "2027-01-20"), { recursive: true }); // kept by the good backup of the 1st, past 14 days by the 4th
    const quiet = { journal: () => {} };
    expect((await backupAll(data, backups, day("2027-02-01"), quiet)).good).toBe(true);
    openStore(join(data, "sponsors.sqlite")).close(); // the indexer's file where the sponsor ledger should be
    const foreign = await backupAll(data, backups, day("2027-02-02"), quiet);
    expect([foreign.good, foreign.refused, existsSync(join(backups, "2027-02-02", GOOD_FILE))]).toEqual([
      false,
      [{ file: "sponsors.sqlite", error: "LedgerRefused" }],
      false,
    ]);
    rmSync(join(data, "sponsors.sqlite"));
    const bd = openDomain(join(data, "bd.sqlite"), BD);
    bd.db.run("UPDATE records SET subject = 'evil', message = replace(message, 'link-1', 'evil-1') WHERE seq = 1");
    bd.close();
    const edited = await backupAll(data, backups, day("2027-02-03"), quiet);
    expect([edited.good, edited.chainsBroken, edited.removed]).toEqual([false, [{ domain: "bd", seq: 1 }], []]);
    const cut = openDomain(join(data, "bd.sqlite"), BD);
    cut.db.run("DELETE FROM records");
    cut.close();
    const lost = await backupAll(data, backups, day("2027-02-04"), quiet);
    expect([lost.good, lost.chainsBroken, lost.headsBroken, lost.heads]).toEqual([false, [], ["bd"], { bd: null }]);
    expect(existsSync(join(backups, "2027-01-20"))).toBe(true); // nothing pruned after a bad backup
  });

  test("the last good backup's heads file gone: named for the alert, the backup not good, nothing thrown", async () => {
    const { data, backups } = await dataDir("headless");
    const quiet = { journal: () => {} };
    expect((await backupAll(data, backups, day("2027-02-01"), quiet)).good).toBe(true);
    rmSync(join(backups, "2027-02-01", "record-heads.json"));
    const next = await backupAll(data, backups, day("2027-02-02"), quiet);
    expect([next.good, next.headsMissing, existsSync(join(backups, "2027-02-02", GOOD_FILE))]).toEqual([
      false,
      "2027-02-01",
      false,
    ]);
  });
});
