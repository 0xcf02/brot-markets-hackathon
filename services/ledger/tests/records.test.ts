/**
 * Purpose: the team-signed record log (Sprint 31; Sprint 33's rule for off-chain records), no cluster: a record signed
 *          by an authorized key at its place (its `seq` and its predecessor's hash in the signed text, the second fix
 *          round) is appended, chained to the one before; a text without its domain line, at another place, not
 *          canonical, naming another domain, lacking its fields or carrying one beyond its five (Sprint 32: a name
 *          beside the body), outside its time window or not after its predecessor's time, signed by another key or a
 *          key the caller does not authorize, or a signature already recorded, is refused and writes nothing. Editing a
 *          row in place breaks the chain at it; a chain re-hashed whole fails at the first row whose signed place no
 *          longer matches; a chain cut at its end still links, and the published head shows it.
 * Version: 0.3.0 (Sprint 32: the five fields; 0.2.0, the second fix round)
 * Sprint:  31 (the ledger service); 32
 */
import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { generateKeyPairSigner, getBase58Decoder, signBytes, type KeyPairSigner } from "@solana/kit";

import { SPONSORS } from "../src/domains";
import * as R from "../src/records";
import { openDomain, type Store } from "../src/store";

const b58 = getBase58Decoder();
const NOW = 1_000_000;
async function signed(signer: KeyPairSigner, message: string, by = signer) {
  const signature = b58.decode(await signBytes(by.keyPair.privateKey, new TextEncoder().encode(message)));
  return { message, signer: signer.address, signature };
}
const record = (subject: string, at = NOW): R.RecordBody => ({
  ...{ domain: "sponsors", kind: "sponsor", subject },
  ...{ body: { name: "Acme", bd: null }, at },
});
const count = (store: Store) => (store.db.query("SELECT count(*) AS n FROM records").get() as { n: number }).n;
/** A record's text at the log's next place. */
const textAt = (store: Store, body: R.RecordBody) => R.recordText(body, R.nextLink(store));

/** Re-hashes every row from the first, as someone with write access to the file could. */
function rehash(store: Store) {
  let prev = R.ZERO_HASH;
  for (const row of store.db.query("SELECT * FROM records ORDER BY seq").all() as Record<string, string>[]) {
    const hash = createHash("sha256").update(`${prev}\n${row.message}\n${row.signer}\n${row.signature}`).digest("hex");
    store.db.run("UPDATE records SET prev_hash = ?, hash = ? WHERE seq = ?", [prev, hash, row.seq!]);
    prev = hash;
  }
}

describe("the team-signed record log", () => {
  test("appends what an authorized key signed at its place, chained; refuses every other record", async () => {
    const [team, other] = [await generateKeyPairSigner(), await generateKeyPairSigner()];
    const store = openDomain(":memory:", SPONSORS);
    const options = { authorized: (s: string) => s === team.address, now: NOW };
    const first = await signed(team, textAt(store, record("A", NOW - 5)));
    expect(first.message.startsWith(`brot-ledger-record/2 sponsors 1 ${R.ZERO_HASH}\n{`)).toBe(true);
    expect(await R.appendRecord(store, "sponsors", first, options)).toBe(1);
    expect(
      await R.appendRecord(store, "sponsors", await signed(team, textAt(store, record("B", NOW - 4))), options),
    ).toBe(2);
    const link = R.nextLink(store);
    const text = R.recordText(record("C"), link);
    const head = text.split("\n")[0];
    const refusals: [string, string][] = [
      [R.canonical(record("C")), "open with"],
      [`${head}\n${JSON.stringify(record("C"), null, 1)}`, "canonical"],
      [R.recordText(record("C"), { seq: 2, prevHash: link.prevHash }), "does not sign record 3"],
      [R.recordText(record("C"), { seq: 3, prevHash: R.ZERO_HASH }), "does not sign record 3"],
      [`${head}\n${R.canonical({ ...record("C"), domain: "bd" })}`, "names the bd domain"],
      [`${head}\n${R.canonical({ domain: "sponsors", kind: "x" })}`, "lacks one of the record's five"],
      // A name beside the body would enter the signed, chained text: refused (Sprint 32's review).
      [`${head}\n${R.canonical({ ...record("C"), name: "A person" })}`, "outside the record's five"],
      [R.recordText(record("C", NOW - 601), link), "not after its predecessor"],
      [R.recordText(record("C", NOW + 61), link), "window"],
      [R.recordText(record("C", NOW - 4), link), "not after its predecessor"],
    ];
    for (const [message, reason] of refusals)
      await expect(R.appendRecord(store, "sponsors", await signed(team, message), options)).rejects.toThrow(reason);
    await expect(R.appendRecord(store, "bd", await signed(team, text), options)).rejects.toThrow(
      "open with brot-ledger-record/2 bd",
    );
    await expect(R.appendRecord(store, "sponsors", await signed(team, text, other), options)).rejects.toThrow(
      "does not verify",
    );
    await expect(R.appendRecord(store, "sponsors", await signed(other, text), options)).rejects.toThrow(
      "may not write",
    );
    await expect(R.appendRecord(store, "sponsors", first, options)).rejects.toThrow("does not sign record 3");
    const fresh = openDomain(":memory:", SPONSORS);
    const stale = await signed(team, textAt(fresh, record("A", NOW - 601)));
    await expect(R.appendRecord(fresh, "sponsors", stale, options)).rejects.toThrow("window");
    expect(count(store)).toBe(2);
    expect(await R.verifyChain(store, "sponsors")).toBeNull();
    expect(await R.verifyChain(store, "bd")).toBe(1);
    store.db.run("UPDATE records SET message = replace(message, 'Acme', 'Evil') WHERE seq = 1");
    expect(await R.verifyChain(store, "sponsors")).toBe(1);
  });

  test("a row removed and the chain re-hashed fails at the next row's signed place; a cut end fails its head", async () => {
    const team = await generateKeyPairSigner();
    const store = openDomain(":memory:", SPONSORS);
    const options = { authorized: () => true, now: NOW };
    for (const [i, subject] of ["A", "B", "C", "D"].entries())
      await R.appendRecord(
        store,
        "sponsors",
        await signed(team, textAt(store, record(subject, NOW - 10 + i))),
        options,
      );
    const head = R.chainHead(store)!;
    expect([head.seq, R.checkHead(store, head)]).toEqual([4, true]);
    store.db.run("DELETE FROM records WHERE seq = 4");
    expect([await R.verifyChain(store, "sponsors"), R.checkHead(store, head)]).toEqual([null, false]);
    store.db.run("DELETE FROM records WHERE seq = 2");
    store.db.run("UPDATE records SET seq = 2 WHERE seq = 3");
    rehash(store);
    expect(await R.verifyChain(store, "sponsors")).toBe(2); // row 3 signed its place as 3, after the old row 2
  });

  test("canonical JSON sorts keys at every depth and keeps no whitespace", () => {
    expect(R.canonical({ b: 1, a: { d: [2, { y: 1, x: 0 }], c: "s" } })).toBe(
      '{"a":{"c":"s","d":[2,{"x":0,"y":1}]},"b":1}',
    );
  });
});
