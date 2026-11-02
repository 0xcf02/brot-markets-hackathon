/**
 * Purpose: the keyed join preparation (Sprint 38; A-3), against a stubbed SDK preparation built on Kit's real compile:
 *          the wallet reaching the preparation as a public address only; the answer's transaction unsigned (every
 *          signature slot zero bytes), with its lifetime, summary, simulation and debit; a refusal as `ok: false` with
 *          its stage; strict terms (any other field refused by name and never echoed, so no private key, seed or secret
 *          is taken; a 64-byte secret key or a seed phrase in `wallet` refused by its shape; at most 2 KB).
 *          Filter: `bun test services/api -t "keyed join"`.
 * Version: 0.1.0
 * Sprint:  38 (the open API with keys, built switched off)
 */
import { describe, expect, test } from "bun:test";
import { BrotRefusal } from "@brot/sdk/read";

import type { JoinTerms } from "../src/keyed/join";
import { json, post, ready, SECRET_SHAPE, SEED, TERMS } from "./keyed-join-kit";
import { fakeLedger, KEY, keyedApi, WALLET } from "./keyed-kit";

describe("keyed join", () => {
  test("ready: an unsigned transaction with its lifetime, summary, simulation and debit; the wallet a public address", async () => {
    const seen: JoinTerms[] = [];
    const api = keyedApi({
      ledger: fakeLedger({ [KEY("a")]: 100 }).ledger,
      prepare: async (t) => (seen.push(t), ready(t.wallet)),
    });
    const r = await post(api, { ...TERMS, turbo: true, slippage_bps: 50, expected_entry_total: "0" });
    expect(r.status).toBe(200);
    const b = await json(r);
    expect(seen[0]).toMatchObject({ wallet: WALLET, side: "yes", amount: 100_000_000n, turbo: true, slippageBps: 50 });
    const wire = Buffer.from(b.transaction, "base64");
    expect(wire[0]).toBe(1); // one signature slot, for the wallet
    expect([...wire.subarray(1, 65)].every((x) => x === 0)).toBe(true); // empty: nothing here signed
    expect(b).toMatchObject({
      ok: true,
      stage: "ready",
      encoding: "base64",
      expected_entry_total: "0",
      min_return_bps: 12_870,
    });
    expect(b.lifetime).toEqual({ blockhash: "11111111111111111111111111111111", last_valid_block_height: "99" });
    expect(b.summary).toMatchObject({ trusted: true, fee_payer: WALLET, network_fee_at_most: "5000" });
    expect(b.simulation).toEqual({
      ok: true,
      error_code: null,
      error_name: null,
      error_message: null,
      units_consumed: "42000",
      logs: ["Program log: ok"],
    });
    expect(b.debit).toEqual({
      amount: "100000000",
      turbo: "0",
      rents: "3000000",
      network_fee: "5000",
      total: "103005000",
    });
  });

  test("a refusal is an answer: ok false with its stage and the program's name for it", async () => {
    const refusal = new BrotRefusal("EntriesClosed");
    const api = keyedApi({
      ledger: fakeLedger({ [KEY("a")]: 100 }).ledger,
      prepare: async () => ({ ok: false, stage: "check", check: { ok: false, refusal } }),
    });
    const b = await json(await post(api, TERMS));
    expect(b).toEqual({
      ok: false,
      stage: "check",
      refusal: { code: refusal.code, name: "EntriesClosed", message: refusal.message },
    });
  });

  test("strict terms: any other field, a secret key's or a seed's shape, a bad amount; never echoed", async () => {
    let calls = 0;
    const api = keyedApi({
      ledger: fakeLedger({ [KEY("a")]: 100 }).ledger,
      prepare: async (t) => (calls++, ready(t.wallet)),
    });
    const unknown =
      "an unknown field: only wallet, campaign, side, amount, turbo, slippage_bps, expected_entry_total are taken";
    const cases: [unknown, string][] = [
      [{ ...TERMS, secret_key: SECRET_SHAPE }, unknown], // the field's name is never echoed (the fix round)
      [{ ...TERMS, seed: SEED }, unknown],
      [{ ...TERMS, [`k_${SECRET_SHAPE.slice(0, 20)}`]: 1 }, unknown],
      [{ ...TERMS, wallet: SECRET_SHAPE }, "wallet must be a public address (base58)"],
      [{ ...TERMS, wallet: SEED }, "wallet must be a public address (base58)"],
      [{ ...TERMS, amount: 100 }, "amount must be a whole number as a string"],
      [{ ...TERMS, amount: "0" }, "amount is out of range"],
      [{ ...TERMS, side: "maybe" }, "side must be yes or no"],
      [{ ...TERMS, slippage_bps: 2_001 }, "slippage_bps must be a whole number from 0 to 2000"],
      [[TERMS], "the body is not a JSON object"],
    ];
    for (const [terms, message] of cases) {
      const r = await post(api, terms);
      const text = await r.text();
      expect([r.status, JSON.parse(text).error]).toEqual([400, { code: "bad_terms", message }]);
      expect(text).not.toContain(SECRET_SHAPE);
      expect(text).not.toContain("abandon");
    }
    expect((await post(api, null, `{"pad":"${"x".repeat(2_100)}"}`)).status).toBe(413);
    expect(calls).toBe(0);
  });
});
