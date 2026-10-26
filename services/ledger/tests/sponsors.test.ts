/**
 * Purpose: the sponsor registry and the exports (Sprint 32; bd/sponsors.ts, bd/private.ts), no cluster: a sponsor's
 *          wallets are one sponsor's at a time, its BD must be live and a wallet of that BD never signs the record, each
 *          version in force `REGISTRY_DELAY` after the ledger recorded it; a BD's export gives its records, the BDs it
 *          referred and the sponsors naming it, and a wallet's export every record naming it (a creator's link, a
 *          sponsor's wallets: the second review). Taken out of registry.test.ts, which keeps the BD registry.
 * Version: 0.1.0
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */
import { describe, expect, test } from "bun:test";

import { exportBd, exportWallet } from "../src/bd/private";
import { appendBdRecord, bdRegistryOf } from "../src/bd/registry";
import { appendSponsorRecord, sponsorOfWallet, sponsorRegistryOf } from "../src/bd/sponsors";
import { BD, SPONSORS } from "../src/domains";
import { REGISTRY_DELAY as D } from "../src/record-rows";
import { openDomain } from "../src/store";
import { addr, teamKey } from "./statement-kit";

const T = 1_801_440_000;

/** A BD registry whose records a team key signs one second apart. */
async function bdLog() {
  const team = await teamKey();
  const store = openDomain(":memory:", BD);
  let t = T;
  const put = async (kind: string, subject: string, body: unknown) => {
    t += 1;
    return appendBdRecord(store, await team.sign(store, "bd", kind, subject, body, t), team.options(t));
  };
  return { store, put };
}

describe("the sponsor registry", () => {
  test("a sponsor's wallets and its BD over time; a wallet held twice or a BD unknown is refused", async () => {
    const { store: bds, put } = await bdLog();
    await put("bd.register", "bd-1", { payout_wallet: addr(1), referred_by: null });
    const team = await teamKey();
    const store = openDomain(":memory:", SPONSORS);
    const reg = () => bdRegistryOf(bds);
    const add = async (kind: string, subject: string, body: unknown, at: number) =>
      appendSponsorRecord(store, reg(), await team.sign(store, "sponsors", kind, subject, body, at), team.options(at));
    await add("sponsor.register", "sponsor-1", { wallets: [addr(40)], bd: "bd-1" }, T + 10);
    await expect(add("sponsor.register", "sponsor-2", { wallets: [addr(40)], bd: null }, T + 20)).rejects.toThrow(
      "sponsor-1's wallet",
    );
    await expect(add("sponsor.register", "sponsor-2", { wallets: [addr(41)], bd: "bd-7" }, T + 20)).rejects.toThrow(
      "unknown or ended",
    );
    await add("sponsor.update", "sponsor-1", { wallets: [addr(40), addr(41)], bd: null }, T + 30);
    const sponsors = sponsorRegistryOf(store);
    expect(sponsorOfWallet(sponsors, addr(40), T + 15)).toBeNull(); // recorded, not yet in force
    expect(sponsorOfWallet(sponsors, addr(40), T + 15 + D)?.version.bd).toBe("bd-1");
    expect(sponsorOfWallet(sponsors, addr(41), T + 15 + D)).toBeNull();
    expect(sponsorOfWallet(sponsors, addr(41), T + 31 + D)?.version.bd).toBeNull();
    // A wallet of the BD a sponsor record names never signs it (the second review).
    const bdKey = await teamKey();
    await put("bd.register", "bd-2", { payout_wallet: bdKey.signer.address, referred_by: null });
    const naming = { wallets: [addr(42)], bd: "bd-2" };
    const signed = await bdKey.sign(store, "sponsors", "sponsor.register", "sponsor-3", naming, T + 40);
    await expect(appendSponsorRecord(store, reg(), signed, bdKey.options(T + 40))).rejects.toThrow("names it");
  });
});

describe("the exports", () => {
  test("a BD's gives the BDs it referred and its sponsors; a wallet's gives every record naming it", async () => {
    const { store, put } = await bdLog();
    await put("bd.register", "bd-1", { payout_wallet: addr(1), referred_by: null });
    await put("bd.register", "bd-2", { payout_wallet: addr(2), referred_by: "bd-1" });
    await put("bd.link", "bd-1", { creator: addr(10) });
    const [sponsors, other] = [openDomain(":memory:", SPONSORS), await teamKey()];
    const body = { wallets: [addr(40)], bd: "bd-1" };
    const signed = await other.sign(sponsors, "sponsors", "sponsor.register", "sponsor-1", body, T + 10);
    await appendSponsorRecord(sponsors, bdRegistryOf(store), signed, other.options(T + 10));
    const files = { bd: store, sponsors, payouts: [] };
    const bd1 = exportBd(files, "bd-1");
    expect([bd1.records.map((r) => r.kind), bd1.referred.map((r) => r.subject), bd1.sponsors.length]).toEqual([
      ["bd.register", "bd.link"],
      ["bd-2"],
      1,
    ]);
    const [creator, sponsor] = [exportWallet(files, addr(10)), exportWallet(files, addr(40))];
    expect([creator.bd.map((r) => r.kind), creator.sponsors.length, sponsor.sponsors.length]).toEqual([
      ["bd.link"],
      0,
      1,
    ]);
  });
});
