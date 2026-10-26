/**
 * Purpose: the statement, Crumbs and Levain commands on files (Sprint 32; scripts/statements/, scripts/crumbs/,
 *          scripts/levain/), no cluster: a BD statement written as the payout pipeline's input (read back by Sprint
 *          31's own `parseEarned`) with its detail, both new files with mode 0600, never over an earlier run's,
 *          carrying the cluster's genesis hash; an indexer file named as another cluster's (a mainnet fork's as
 *          mainnet's too), a data directory bound to another cluster or without its files, and an unknown BD refused by
 *          name; one BD's own detail written alone with `--bd` (the privacy review), refused with another program; a
 *          week closed, its summary naming no wallet; the snapshot written privately, a cutoff other than 2027-03-16
 *          marked a rehearsal by its name and inside; and the Levain packages written with the transaction step named
 *          as off until `credits_set`'s SDK builder lands, and built when one is injected.
 * Version: 0.3.0 (the third review: the data directory's cluster, a fork; 0.2.0, `--cluster`)
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */
import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { REHEARSAL, snapshotCommand } from "../../../scripts/crumbs/snapshot";
import { weekCommand } from "../../../scripts/crumbs/week";
import { goalsCommand, PACKAGE_STEP_OFF } from "../../../scripts/levain/goals";
import { writeCommand } from "../../../scripts/statements/write";
import { appendBdRecord } from "../src/bd/registry";
import { BD, CRUMBS, fileOf, LEVAIN, PRICES, SPONSORS } from "../src/domains";
import { parseEarned } from "../src/payouts/earned";
import { storePrice } from "../src/prices/recorder";
import { openDomain } from "../src/store";
import { FORK } from "../../indexer/src/cluster";
import { creditsSet } from "../../indexer/tests/fake-chain-v5";
import { GENESIS } from "../../keeper/src/cluster-check";
import { addr, Chain, configWith, DAY, FEB, LOCAL_GENESIS, SOL, teamKey, USD } from "./statement-kit";

const root = mkdtempSync(join(tmpdir(), "brot-statements-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const [CREATOR, BD_WALLET, KOL] = [addr(1), addr(2), addr(3)];

/** A data directory bound to the local cluster, its indexer file stamped `stamp` (a local cluster's by default). */
async function dataDir(name: string, stamp = LOCAL_GENESIS) {
  const dir = join(root, name);
  const open = (file: string, spec: Parameters<typeof openDomain>[1]) =>
    openDomain(fileOf(dir, file), spec, { cluster: "local" });
  const indexerPath = join(dir, "indexer.sqlite");
  const { mkdirSync } = await import("node:fs");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const chain = new Chain();
  chain.add(FEB, [configWith(), creditsSet(KOL, addr(4), 5, 1)]);
  chain.campaign({
    ...{ address: addr(10), creator: CREATOR, openedAt: FEB + DAY, outcome: 2 },
    joins: [
      { baker: addr(20), side: 0, amount: 40n * SOL, t: FEB + DAY + 10, usd: 6_000n * USD },
      { baker: addr(21), side: 1, amount: 60n * SOL, t: FEB + DAY + 20, usd: 9_000n * USD },
    ],
    ...{ finalizedAt: FEB + 3 * DAY, collectedAt: FEB + 3 * DAY + 60 },
  });
  chain.add(FEB + 9 * DAY, [configWith()]);
  (await chain.indexer(indexerPath, stamp)).close();
  const prices = open("prices.sqlite", PRICES);
  storePrice(
    prices,
    {
      publishTime: BigInt(FEB + 7 * DAY - 5),
      price: 15_000_000_000n,
      conf: 1n,
      exponent: -8,
      postedSlot: 1n,
      source: "chain",
    },
    0,
  );
  prices.close();
  const team = await teamKey();
  const bd = open("bd.sqlite", BD);
  for (const [kind, body, at] of [
    ["bd.register", { payout_wallet: BD_WALLET, referred_by: null }, FEB + 100],
    ["bd.link", { creator: CREATOR }, FEB + 200],
  ] as const)
    await appendBdRecord(bd, await team.sign(bd, "bd", kind, "bd-1", body, at), team.options(at));
  bd.close();
  for (const [file, spec] of [
    ["sponsors.sqlite", SPONSORS],
    ["crumbs.sqlite", CRUMBS],
    ["levain.sqlite", LEVAIN],
  ] as const)
    open(file, spec).close();
  return { dir, indexerPath };
}

const mode = (path: string) => statSync(path).mode & 0o777;

/** The inputs' flags for a data directory: the kit's indexer files record a local cluster. */
const IN = (indexerPath: string, dir: string, cluster = "local") => [
  ...["--cluster", cluster, "--indexer", indexerPath, "--data-dir", dir],
];

describe("the statement commands", () => {
  test("a BD statement the pipeline reads, its detail, both 0600, never over an earlier run's", async () => {
    const { dir, indexerPath } = await dataDir("bd");
    const out = join(root, "bd-out");
    const argv = ["--program", "bd", ...IN(indexerPath, dir), "--out", out];
    const summary = await writeCommand(argv);
    expect(summary).toContain("Wallets: 1; earned so far: 0.400000000 SOL");
    const [statement, detail] = summary.split("Written (mode 0600): ")[1]!.trim().split(", ");
    const earned = parseEarned(readFileSync(statement!, "utf8"), "bd");
    expect([earned.genesis, earned.lines as unknown[]]).toEqual([
      LOCAL_GENESIS,
      [{ wallet: BD_WALLET, earned: "400000000", components: { commission: "400000000" } }],
    ]);
    expect(JSON.parse(readFileSync(detail!, "utf8")).campaigns[0]).toMatchObject({
      band: "10%",
      fee_base: "4000000000",
    });
    expect([mode(statement!), mode(detail!), mode(out)]).toEqual([0o600, 0o600, 0o700]);
    await expect(writeCommand(argv)).rejects.toThrow("already holds");
    await expect(writeCommand(["--program", "bd", ...IN(indexerPath, root), "--out", out])).rejects.toThrow(
      "holds no prices.sqlite",
    );
    await expect(writeCommand(["--program", "nope", ...IN(indexerPath, dir), "--out", out])).rejects.toThrow(
      "no payout program",
    );
    // The indexer's file was built from a local cluster: named as devnet's, it is refused (the second review).
    await expect(
      writeCommand(["--program", "bd", ...IN(indexerPath, dir, "devnet"), "--out", join(root, "x")]),
    ).rejects.toThrow("another cluster than devnet");
    // A devnet indexer file with a data directory bound to the local cluster, and a mainnet fork's file named as
    // mainnet's: both refused (the third review).
    const devnet = await dataDir("devnet-index", GENESIS.devnet);
    await expect(
      writeCommand(["--program", "bd", ...IN(devnet.indexerPath, devnet.dir, "devnet"), "--out", join(root, "y")]),
    ).rejects.toThrow("cluster is local, not devnet");
    const fork = await dataDir("fork-index", `${FORK}${GENESIS.mainnet}`);
    await expect(
      writeCommand(["--program", "bd", ...IN(fork.indexerPath, fork.dir, "mainnet"), "--out", join(root, "z")]),
    ).rejects.toThrow("another cluster than mainnet");
    // One BD's own detail, to send to that BD alone: no statement file, no other BD's lines.
    const own = await writeCommand([...argv, "--bd", "bd-1"].map((a) => (a === out ? join(root, "bd-1-out") : a)));
    const ownPath = own.split("Written (mode 0600): ")[1]!.trim();
    expect([ownPath.endsWith(`bd-detail-bd-1-${statement!.split("-").at(-1)}`), mode(ownPath)]).toEqual([true, 0o600]);
    expect(JSON.parse(readFileSync(ownPath, "utf8"))).toMatchObject({ bd: "bd-1", referrals: [], held: [] });
    await expect(writeCommand([...argv, "--bd", "bd-9"])).rejects.toThrow("not in the BD registry");
    await expect(writeCommand([...argv.slice(0, 1), "vouchers", ...argv.slice(2), "--bd", "bd-1"])).rejects.toThrow(
      "--program bd only",
    );
  });

  test("a week closed with totals only; the snapshot private; the Levain packages, the step off or built", async () => {
    const { dir, indexerPath } = await dataDir("crumbs");
    const week = await weekCommand(["--week", "2027-W05", ...IN(indexerPath, dir)], () => FEB + 9 * DAY);
    expect(week).toContain("Fee base 4.000000000 SOL; the fund's cap (10%) 0.400000000 SOL");
    expect(week).not.toContain(addr(20));
    const snap = await snapshotCommand([
      ...[...IN(indexerPath, dir), "--out", join(root, "snap")],
      ...["--at", "2027-02-09T00:00:00Z"],
    ]);
    const snapPath = snap.split("Written (mode 0600): ")[1]!.trim();
    const snapFile = JSON.parse(readFileSync(snapPath, "utf8"));
    expect([mode(snapPath), snapFile.wallets]).toEqual([
      0o600,
      [{ wallet: addr(20), earned: "6000", redeemed: "0", balance: "6000", pending: 0 }],
    ]);
    // A cutoff other than 2027-03-16 is a rehearsal, by its name and inside: never mistaken for the snapshot.
    expect([snapPath.includes("crumbs-rehearsal-2027-02-09-"), snapFile.rehearsal, snap]).toEqual([
      true,
      REHEARSAL,
      expect.stringContaining(REHEARSAL),
    ]);
    const off = await goalsCommand([...IN(indexerPath, dir), "--out", join(root, "goals")]);
    expect(off).toContain(PACKAGE_STEP_OFF);
    const built = await goalsCommand([...IN(indexerPath, dir), "--out", join(root, "goals-built")], async () => "AQID");
    const file = JSON.parse(readFileSync(built.split("Written (mode 0600): ")[1]!.trim(), "utf8"));
    expect([file.transaction, file.progress[0].creator, file.genesis]).toEqual(["built", KOL, LOCAL_GENESIS]);
  });
});
