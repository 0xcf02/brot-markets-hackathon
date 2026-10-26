/**
 * Purpose: the BD and sponsor registries (Sprint 32; bd/registry.ts, bd/sponsors.ts, bd/private.ts), no cluster: an
 *          admin's team-signed records project each BD's payout wallets with who entered each, its links and its end,
 *          each change in force `REGISTRY_DELAY` after the ledger recorded it (the review); a record the registry
 *          contradicts is refused and writes nothing (an id twice, a BD unknown or ended, a creator already linked, a
 *          pair linked before, a BD's own wallet either way, a record its own wallet signed, a referrer unknown or
 *          itself, a body with a field too many: a name never enters the signed text); a sponsor's wallets are one
 *          sponsor's at a time and its BD must be live; the personal fields live beside the log, bounded, and erasing
 *          them appends a signed record and deletes the row in one transaction, leaving no byte of the name in the
 *          file or its WAL and the chain whole; an export gives the subject's fields and records.
 * Version: 0.1.0 (the review: effective times, a BD's own signature, rule 5 both ways, the erased bytes)
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */
import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { erasePrivate, exportSubject, privateOf, setPrivate } from "../src/bd/private";
import { appendBdRecord, bdRegistryOf, walletAt } from "../src/bd/registry";
import { appendSponsorRecord, sponsorOfWallet, sponsorRegistryOf } from "../src/bd/sponsors";
import { BD, SPONSORS } from "../src/domains";
import { REGISTRY_DELAY as D } from "../src/record-rows";
import { verifyChain } from "../src/records";
import { checkpoint, openDomain } from "../src/store";
import { addr, teamKey } from "./statement-kit";

const T = 1_801_440_000;
const count = (store: ReturnType<typeof openDomain>) =>
  (store.db.query("SELECT count(*) AS n FROM records").get() as { n: number }).n;

async function bdLog(path = ":memory:") {
  const team = await teamKey();
  const store = openDomain(path, BD);
  let t = T;
  const put = async (kind: string, subject: string, body: unknown) => {
    t += 1;
    return appendBdRecord(store, await team.sign(store, "bd", kind, subject, body, t), team.options(t));
  };
  return { team, store, put };
}

describe("the BD registry", () => {
  test("projects the wallets with who entered each, the links and the end; refuses what contradicts it", async () => {
    const { team, store, put } = await bdLog();
    await put("bd.register", "bd-1", { payout_wallet: addr(1), referred_by: null });
    await put("bd.register", "bd-2", { payout_wallet: addr(2), referred_by: "bd-1" });
    await put("bd.link", "bd-1", { creator: addr(10) });
    await put("bd.wallet", "bd-1", { payout_wallet: addr(3) });
    const refusals: [string, string, unknown, string][] = [
      ["bd.register", "bd-1", { payout_wallet: addr(4), referred_by: null }, "already registered"],
      ["bd.register", "bd-3", { payout_wallet: addr(4), referred_by: "bd-3" }, "cannot refer itself"],
      ["bd.register", "bd-3", { payout_wallet: addr(4), referred_by: "bd-9" }, "unknown or ended"],
      ["bd.register", "bd-3", { payout_wallet: addr(4), referred_by: null, name: "Ana" }, "the bd.register body"],
      ["bd.register", "Ana Silva", { payout_wallet: addr(4), referred_by: null }, "not a BD id"],
      ["bd.register", "bd-3", { payout_wallet: team.signer.address, referred_by: null }, "own wallet cannot sign"],
      ["bd.link", "bd-9", { creator: addr(11) }, "not registered"],
      ["bd.link", "bd-2", { creator: addr(10) }, "has a live link"],
      ["bd.link", "bd-2", { creator: addr(2) }, "its own wallet"],
      ["bd.unlink", "bd-2", { creator: addr(10), reason: "request" }, "no live link"],
      ["bd.wallet", "bd-1", { payout_wallet: addr(3) }, "already the BD's payout wallet"],
      ["bd.wallet", "bd-1", { payout_wallet: addr(10) }, "one of its linked creators"],
      ["bd.rename", "bd-1", {}, "not a BD registry kind"],
    ];
    for (const [kind, subject, body, reason] of refusals) {
      const signed = await team.sign(store, "bd", kind, subject, body, T + 100);
      await expect(appendBdRecord(store, signed, team.options(T + 100))).rejects.toThrow(reason);
    }
    expect(count(store)).toBe(4);
    await put("bd.unlink", "bd-1", { creator: addr(10), reason: "inactive" });
    await expect(put("bd.link", "bd-1", { creator: addr(10) })).rejects.toThrow("linked before");
    await put("bd.link", "bd-2", { creator: addr(10) });
    await put("bd.end", "bd-2", { reason: "contract" });
    await expect(put("bd.link", "bd-2", { creator: addr(12) })).rejects.toThrow("ended");
    const reg = bdRegistryOf(store);
    const bd1 = reg.bds.get("bd-1")!;
    expect(bd1.wallets.map((w) => [w.wallet, w.from, w.signer])).toEqual([
      [addr(1), T + 1 + D, team.signer.address],
      [addr(3), T + 4 + D, team.signer.address],
    ]);
    // Each change in force REGISTRY_DELAY after it was recorded: none reaches back into what a statement counted.
    expect([T + 1, T + 3 + D, T + 4 + D].map((t) => walletAt(bd1, t))).toEqual([null, addr(1), addr(3)]);
    expect(reg.links.map((l) => [l.bd, l.from, l.endReason])).toEqual([
      ["bd-1", T + 3 + D, "inactive"],
      ["bd-2", T + 7 + D, "bd-end"],
    ]);
  });

  test("personal fields beside the log: bounded, erased by a signed record, the chain whole; an export", async () => {
    const { team, store, put } = await bdLog();
    await put("bd.register", "bd-1", { payout_wallet: addr(1), referred_by: null });
    const fields = { displayName: "A BD", contact: "@handle", contractRef: "C-001" };
    setPrivate(store, "bd-1", fields, { by: "role:admin", now: T });
    expect(privateOf(store, "bd-1")).toMatchObject({
      displayName: "A BD",
      contact: "@handle",
      updatedBy: "role:admin",
    });
    expect(() => setPrivate(store, "bd-1", { displayName: "x\ny" }, { by: "role:admin", now: T })).toThrow(
      "plain text",
    );
    expect(() => setPrivate(store, "bd-1", { displayName: "x" }, { by: "Ana", now: T })).toThrow("operator id");
    const text = store.db.query("SELECT group_concat(message) AS m FROM records").get() as { m: string };
    expect(text.m.includes("A BD")).toBe(false);
    const erasure = await team.sign(store, "bd", "private.erased", "bd-1", {}, T + 50);
    const append = (alongside: () => void) => appendBdRecord(store, erasure, { ...team.options(T + 50), alongside });
    await erasePrivate(store, "bd-1", erasure, append);
    expect(privateOf(store, "bd-1")).toBeNull();
    expect(await verifyChain(store, "bd")).toBeNull();
    expect(exportSubject(store, "bd-1").records.map((r) => r.kind)).toEqual(["bd.register", "private.erased"]);
  });

  test("an erasure leaves no byte of the name in the file or its WAL; a refused record erases nothing", async () => {
    const dir = mkdtempSync(join(tmpdir(), "brot-s32-erase-"));
    try {
      const path = join(dir, "bd.sqlite");
      const { team, store, put } = await bdLog(path);
      await put("bd.register", "bd-1", { payout_wallet: addr(1), referred_by: null });
      const NAME = "Zelda Quixote Baker";
      setPrivate(store, "bd-1", { displayName: NAME, contact: "zq@example.invalid" }, { by: "role:admin", now: T });
      checkpoint(store);
      const bytes = () =>
        [path, `${path}-wal`]
          .filter(existsSync)
          .map((p) => readFileSync(p).toString("latin1"))
          .join("");
      expect(bytes().includes(NAME)).toBe(true); // the name is in the file before the erasure
      const early = await team.sign(store, "bd", "private.erased", "bd-1", {}, T + 40);
      const refused = (alongside: () => void) =>
        appendBdRecord(store, early, { authorized: () => false, now: T + 40, alongside });
      await expect(erasePrivate(store, "bd-1", early, refused)).rejects.toThrow("may not write");
      expect(privateOf(store, "bd-1")?.displayName).toBe(NAME); // no record, no delete: one transaction
      const erasure = await team.sign(store, "bd", "private.erased", "bd-1", {}, T + 50);
      const append = (alongside: () => void) => appendBdRecord(store, erasure, { ...team.options(T + 50), alongside });
      await erasePrivate(store, "bd-1", erasure, append);
      store.close();
      expect([bytes().includes(NAME), bytes().includes("zq@example.invalid")]).toEqual([false, false]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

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
  });
});
