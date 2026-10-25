/**
 * Purpose: the team-signed record log (Sprint 31; Sprint 33's rule for off-chain records), no cluster: a record signed
 *          by an authorized key is appended with its text, signer and signature, chained to the one before; a text
 *          without its domain line, not canonical, naming another domain, lacking its fields, outside its time window,
 *          signed by another key or by a key the caller does not authorize, or a signature already recorded, is refused
 *          and writes nothing. Editing a row in place breaks the chain at it; a chain re-hashed whole with a forged
 *          signature fails at that row's signature; a chain cut at its end still links, and the published head shows it.
 * Version: 0.1.0 (the fix round)
 * Sprint:  31 (the ledger service)
 */
import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { generateKeyPairSigner, getBase58Decoder, signBytes, type KeyPairSigner } from "@solana/kit";

import { SPONSORS } from "../src/domains";
import {
  appendRecord,
  canonical,
  chainHead,
  checkHead,
  recordText,
  verifyChain,
  type RecordBody,
} from "../src/records";
import { openDomain, type Store } from "../src/store";

const b58 = getBase58Decoder();
const NOW = 1_000_000;
async function signed(signer: KeyPairSigner, message: string, by = signer) {
  const signature = b58.decode(await signBytes(by.keyPair.privateKey, new TextEncoder().encode(message)));
  return { message, signer: signer.address, signature };
}
const record = (subject: string, at = NOW): RecordBody => ({
  domain: "sponsors",
  kind: "sponsor",
  subject,
  body: { name: "Acme", bd: null },
  at,
});
const count = (store: Store) => (store.db.query("SELECT count(*) AS n FROM records").get() as { n: number }).n;

/** Re-hashes every row from the first, as someone with write access to the file could. */
function rehash(store: Store) {
  let prev = "0".repeat(64);
  for (const row of store.db.query("SELECT * FROM records ORDER BY seq").all() as Record<string, string>[]) {
    const hash = createHash("sha256").update(`${prev}\n${row.message}\n${row.signer}\n${row.signature}`).digest("hex");
    store.db.run("UPDATE records SET prev_hash = ?, hash = ? WHERE seq = ?", [prev, hash, row.seq!]);
    prev = hash;
  }
}

describe("the team-signed record log", () => {
  test("appends what an authorized key signed, chained; refuses every other record and writes nothing", async () => {
    const [team, other] = [await generateKeyPairSigner(), await generateKeyPairSigner()];
    const store = openDomain(":memory:", SPONSORS);
    const options = { authorized: (s: string) => s === team.address, now: NOW };
    const first = await signed(team, recordText(record("A")));
    expect(first.message.startsWith("brot-ledger-record/1 sponsors\n{")).toBe(true);
    expect(await appendRecord(store, "sponsors", first, options)).toBe(1);
    expect(await appendRecord(store, "sponsors", await signed(team, recordText(record("B"))), options)).toBe(2);
    const text = recordText(record("C"));
    const refusals: [() => Promise<unknown>, string][] = [
      [async () => appendRecord(store, "sponsors", await signed(team, canonical(record("C"))), options), "open with"],
      [
        async () =>
          appendRecord(
            store,
            "sponsors",
            await signed(team, `${text.split("\n")[0]}\n${JSON.stringify(record("C"), null, 1)}`),
            options,
          ),
        "canonical",
      ],
      [async () => appendRecord(store, "bd", await signed(team, text), options), "open with brot-ledger-record/1 bd"],
      [
        async () =>
          appendRecord(
            store,
            "sponsors",
            await signed(team, `brot-ledger-record/1 sponsors\n${canonical({ ...record("C"), domain: "bd" })}`),
            options,
          ),
        "names the bd domain",
      ],
      [
        async () =>
          appendRecord(
            store,
            "sponsors",
            await signed(team, `brot-ledger-record/1 sponsors\n${canonical({ domain: "sponsors", kind: "x" })}`),
            options,
          ),
        "lacks",
      ],
      [
        async () => appendRecord(store, "sponsors", await signed(team, recordText(record("C", NOW - 601))), options),
        "window",
      ],
      [
        async () => appendRecord(store, "sponsors", await signed(team, recordText(record("C", NOW + 61))), options),
        "window",
      ],
      [async () => appendRecord(store, "sponsors", await signed(team, text, other), options), "does not verify"],
      [async () => appendRecord(store, "sponsors", await signed(other, text), options), "may not write"],
      [async () => appendRecord(store, "sponsors", first, options), "already recorded"],
    ];
    for (const [attempt, reason] of refusals) await expect(attempt()).rejects.toThrow(reason);
    expect(count(store)).toBe(2);
    expect(await verifyChain(store, "sponsors")).toBeNull();
    expect(await verifyChain(store, "bd")).toBe(1);
    store.db.run("UPDATE records SET message = replace(message, 'Acme', 'Evil') WHERE seq = 1");
    expect(await verifyChain(store, "sponsors")).toBe(1);
  });

  test("a chain re-hashed whole fails at the forged signature; a chain cut at its end fails its published head", async () => {
    const team = await generateKeyPairSigner();
    const store = openDomain(":memory:", SPONSORS);
    const options = { authorized: () => true, now: NOW };
    for (const subject of ["A", "B", "C"])
      await appendRecord(store, "sponsors", await signed(team, recordText(record(subject))), options);
    const head = chainHead(store)!;
    expect(head.seq).toBe(3);
    expect(checkHead(store, head)).toBe(true);
    store.db.run("DELETE FROM records WHERE seq = 3");
    expect(await verifyChain(store, "sponsors")).toBeNull();
    expect(checkHead(store, head)).toBe(false);
    store.db.run("UPDATE records SET message = replace(message, 'Acme', 'Evil') WHERE seq = 2");
    rehash(store);
    expect(await verifyChain(store, "sponsors")).toBe(2);
  });

  test("canonical JSON sorts keys at every depth and keeps no whitespace", () => {
    expect(canonical({ b: 1, a: { d: [2, { y: 1, x: 0 }], c: "s" } })).toBe(
      '{"a":{"c":"s","d":[2,{"x":0,"y":1}]},"b":1}',
    );
  });
});
