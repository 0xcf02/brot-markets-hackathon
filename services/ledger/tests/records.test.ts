/**
 * Purpose: the team-signed record log (Sprint 31; Sprint 33's rule for off-chain records), no cluster: a record signed
 *          by an authorized key is appended with its message, signer and signature, chained to the one before; a message
 *          that is not canonical, names another domain, lacks its fields, is signed by another key or by a key the
 *          caller does not authorize, is refused and writes nothing; editing a row in place breaks the chain at it.
 * Version: 0.0.1
 * Sprint:  31 (the ledger service)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner, getBase58Decoder, signBytes, type KeyPairSigner } from "@solana/kit";

import { SPONSORS } from "../src/domains";
import { appendRecord, canonical, verifyChain } from "../src/records";
import { openDomain } from "../src/store";

const b58 = getBase58Decoder();
async function signed(signer: KeyPairSigner, body: Record<string, unknown>, by = signer) {
  const message = canonical(body);
  const signature = b58.decode(await signBytes(by.keyPair.privateKey, new TextEncoder().encode(message)));
  return { message, signer: signer.address, signature };
}
const record = (subject: string, at = 1) => ({
  domain: "sponsors",
  kind: "sponsor",
  subject,
  body: { name: "Acme", bd: null },
  at,
});

describe("the team-signed record log", () => {
  test("appends what an authorized key signed, chained; refuses every other record and writes nothing", async () => {
    const [team, other] = [await generateKeyPairSigner(), await generateKeyPairSigner()];
    const store = openDomain(":memory:", SPONSORS);
    const options = { authorized: (s: string) => s === team.address, now: 100 };
    expect(await appendRecord(store, "sponsors", await signed(team, record("A")), options)).toBe(1);
    expect(await appendRecord(store, "sponsors", await signed(team, record("B")), options)).toBe(2);
    const pretty = { ...(await signed(team, record("C"))), message: JSON.stringify(record("C"), null, 1) };
    const refusals: [() => Promise<unknown>, string][] = [
      [() => appendRecord(store, "sponsors", pretty, options), "canonical"],
      [async () => appendRecord(store, "bd", await signed(team, record("C")), options), "names the sponsors domain"],
      [
        async () => appendRecord(store, "sponsors", await signed(team, { domain: "sponsors", kind: "x" }), options),
        "lacks",
      ],
      [async () => appendRecord(store, "sponsors", await signed(team, record("C"), other), options), "does not verify"],
      [async () => appendRecord(store, "sponsors", await signed(other, record("C")), options), "may not write"],
    ];
    for (const [attempt, reason] of refusals) await expect(attempt()).rejects.toThrow(reason);
    expect((store.db.query("SELECT count(*) AS n FROM records").get() as { n: number }).n).toBe(2);
    expect(verifyChain(store)).toBeNull();
    store.db.run("UPDATE records SET message = replace(message, 'Acme', 'Evil') WHERE seq = 1");
    expect(verifyChain(store)).toBe(1);
  });

  test("canonical JSON sorts keys at every depth and keeps no whitespace", () => {
    expect(canonical({ b: 1, a: { d: [2, { y: 1, x: 0 }], c: "s" } })).toBe(
      '{"a":{"c":"s","d":[2,{"x":0,"y":1}]},"b":1}',
    );
  });
});
