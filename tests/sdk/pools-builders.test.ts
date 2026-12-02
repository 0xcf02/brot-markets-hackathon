/**
 * Purpose: the SDK's builders and signed-bytes summary for Sprint 53's kinds 11 (`DammV2FeesAtLeast`), 13 (`ClmmFeesAtLeast`)
 *          and 14 (`DbcGraduatedWithin`) and a house demonstration's operator trailer (QUESTION-FORMATS-SPEC 1.0.6 sections 5.3
 *          and 7.9): kind 14 passes the pool's `PoolConfig` read-only after the listed slots of all three openings and no other
 *          counter kind does; a house opening of kinds 9 to 18 may carry exactly two operator keys as 64 bytes after the
 *          arguments (one key leaves the second zero, none no trailer), the summary trusts those bytes and says the keys, and any
 *          other length, or a trailer on any other kind, is untrusted as the program refuses it (`BadInstructionData`).
 *          The bytes the program takes are the parity of tests/sdk/pools-open-parity.test.ts and the kit's own tests.
 *          Filter: `bun test tests/ -t "kinds 11, 13 and 14 in the builders"`.
 * Version: 0.1.0
 * Sprint:  54 (lane qw)
 */
import { describe, expect, test } from "bun:test";
import { AccountRole, generateKeyPairSigner, getAddressEncoder, type Address, type Instruction } from "@solana/kit";

import * as R from "@brot/sdk/read";
import { ReaderKind } from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import * as P from "../brot/program";

const K = ReaderKind;
const FIXED = 79 + 1; // the arguments (79) and the instruction's 1-byte tag
const addresses = async (n: number): Promise<Address[]> =>
  Promise.all(Array.from({ length: n }, async () => (await generateKeyPairSigner()).address));
const itemOf = (ix: Instruction) => T.summarizeInstructions([ix]).items[0];
const withData = (ix: Instruction, data: Uint8Array): Instruction => ({ ...ix, data });
const ask = (kind: number, target: bigint) => ({ id: 11n + BigInt(kind), kind, target, deadlineAt: 2_000_000_000n });

describe("kinds 11, 13 and 14 in the builders", () => {
  test("kind 14 passes the pool's config read-only after the listed slots of all three openings, and needs it", async () => {
    const [creator, opener] = await Promise.all([generateKeyPairSigner(), generateKeyPairSigner()]);
    const [pool, config] = await addresses(2);
    const free = { ...ask(K.DbcGraduatedWithin, 3_600n), expectedParamsVersion: 0 };
    const paid = { ...free, tier: P.Tier.Loaf, maxLamports: 9n * P.SOL };
    const at = { metricAccount: pool, curveConfig: config };
    for (const [ix, listed] of [
      [await T.buildOpenCampaign({ creator, args: paid, ...at }), 10],
      [await T.buildOpenWithCredit({ creator, args: { ...free, tier: P.Tier.Loaf }, ...at }), 11],
      [await T.buildHouseOpenCampaign({ opener, args: free, ...at }), 10],
    ] as const) {
      const accounts = ix.accounts!;
      expect(accounts.slice(listed)).toEqual([{ address: config, role: AccountRole.READONLY }]);
      const item = itemOf(ix);
      expect(item.trusted).toBe(true);
      expect(item.text).toContain(`DbcGraduatedWithin of Meteora curve ${pool}`);
      expect(item.text).toContain(`with its curve config ${config}`);
      for (const shape of [
        [...accounts.slice(0, listed), { address: config, role: AccountRole.WRITABLE }],
        [...accounts, { address: pool, role: AccountRole.READONLY }],
        accounts.slice(0, listed),
      ])
        expect(itemOf({ ...ix, accounts: shape }).trusted).toBe(false);
    }
    await expect(T.buildOpenCampaign({ creator, args: paid, metricAccount: pool })).rejects.toThrow("need it");
    // The two other counter kinds take no config.
    for (const kind of [K.DammV2FeesAtLeast, K.ClmmFeesAtLeast])
      await expect(T.buildOpenCampaign({ creator, args: { ...paid, kind }, ...at })).rejects.toThrow(
        "only DbcGraduated and DbcGraduatedWithin",
      );
  });

  test("a house opening's trailer is the two keys after the arguments; one key leaves the second zero; none adds nothing", async () => {
    const opener = await generateKeyPairSigner();
    const [pool, a, b, c] = await addresses(4);
    const enc = (k: Address) => getAddressEncoder().encode(k) as Uint8Array;
    const args = { ...ask(K.DammV2FeesAtLeast, 20n * P.SOL), expectedParamsVersion: 0 };
    const plain = await T.buildHouseOpenCampaign({ opener, args, metricAccount: pool });
    expect(plain.data!.length).toBe(FIXED);
    for (const operators of [undefined, []]) {
      const same = await T.buildHouseOpenCampaign({ opener, args, metricAccount: pool, operators });
      expect(Uint8Array.from(same.data!)).toEqual(Uint8Array.from(plain.data!));
    }
    const two = await T.buildHouseOpenCampaign({ opener, args, metricAccount: pool, operators: [a, b] });
    expect(two.data!.length).toBe(FIXED + 64);
    expect(Uint8Array.from(two.data!.slice(0, FIXED))).toEqual(Uint8Array.from(plain.data!));
    expect(Uint8Array.from(two.data!.slice(FIXED))).toEqual(Uint8Array.from([...enc(a), ...enc(b)]));
    const one = await T.buildHouseOpenCampaign({ opener, args, metricAccount: pool, operators: [a] });
    expect(Uint8Array.from(one.data!.slice(FIXED))).toEqual(Uint8Array.from([...enc(a), ...new Uint8Array(32)]));
    // The builder cannot encode what the program refuses: three keys, or keys on a kind outside 9 to 18.
    await expect(T.buildHouseOpenCampaign({ opener, args, metricAccount: pool, operators: [a, b, c] })).rejects.toThrow(
      "at most two",
    );
    const supply = { ...args, kind: K.SupplyAtMost };
    await expect(
      T.buildHouseOpenCampaign({ opener, args: supply, metricAccount: pool, operators: [a] }),
    ).rejects.toThrow("kinds 9 to 18");
  });

  test("the summary trusts the trailer's bytes on a kind 9 to 18 and says the keys; any other length or kind is not trusted", async () => {
    const opener = await generateKeyPairSigner();
    const [pool, a, b] = await addresses(3);
    const args = { ...ask(K.ClmmFeesAtLeast, 20n * P.SOL), expectedParamsVersion: 0 };
    const plain = await T.buildHouseOpenCampaign({ opener, args, metricAccount: pool });
    expect(itemOf(plain).text).not.toContain("operator key");
    const named = await T.buildHouseOpenCampaign({ opener, args, metricAccount: pool, operators: [a, b] });
    const item = itemOf(named);
    expect(item.trusted).toBe(true);
    expect(item.text).toContain(
      `names the operator keys ${a} (${R.OPERATOR_ROLE_FALLBACK}) and ${b} (${R.OPERATOR_ROLE_FALLBACK}), refused at every entry`,
    );
    const alone = itemOf(await T.buildHouseOpenCampaign({ opener, args, metricAccount: pool, operators: [a] }));
    expect(alone.text).toContain(`names the operator key ${a} (${R.OPERATOR_ROLE_FALLBACK}), refused`);
    const zero = withData(plain, Uint8Array.from([...plain.data!, ...new Uint8Array(64)]));
    expect(itemOf(zero)).toMatchObject({ trusted: true });
    expect(itemOf(zero).text).toContain("names no operator key");
    // Any other length: 1, 63, 65 and 128 bytes after the arguments.
    for (const extra of [1, 63, 65, 128]) {
      const bad = itemOf(withData(plain, Uint8Array.from([...plain.data!, ...new Uint8Array(extra)])));
      expect([bad.trusted, bad.text]).toEqual([
        false,
        expect.stringContaining("the data is not the instruction's size"),
      ]);
    }
    // A trailer on a kind outside 9 to 18, even all zero, which the program refuses (`BadInstructionData`).
    const supply = await T.buildHouseOpenCampaign({
      opener,
      args: { ...args, kind: K.SupplyAtMost },
      metricAccount: pool,
    });
    const refused = itemOf(withData(supply, Uint8Array.from([...supply.data!, ...new Uint8Array(64)])));
    expect([refused.trusted, refused.text]).toEqual([
      false,
      expect.stringContaining("rides only a house opening of kinds 9 to 18"),
    ]);
    // No other instruction may carry a trailer: a paid opening with 64 more bytes is not its size.
    const creator = await generateKeyPairSigner();
    const paid = await T.buildOpenCampaign({
      creator,
      args: { ...args, tier: P.Tier.Loaf, maxLamports: 9n * P.SOL },
      metricAccount: pool,
    });
    expect(itemOf(withData(paid, Uint8Array.from([...paid.data!, ...new Uint8Array(64)]))).trusted).toBe(false);
  });

  test("the summary says kinds 11 and 13 in words, in lamports of the SOL side, and kind 14's window in seconds", async () => {
    const opener = await generateKeyPairSigner();
    const [pool] = await addresses(1);
    const say = async (kind: number, target: bigint, extra: object = {}) =>
      itemOf(
        await T.buildHouseOpenCampaign({
          opener,
          args: { ...ask(kind, target), expectedParamsVersion: 0 },
          metricAccount: pool,
          ...extra,
        }),
      ).text;
    expect(await say(K.DammV2FeesAtLeast, 20n * P.SOL)).toContain(
      `DammV2FeesAtLeast of Meteora DAMM v2 pool ${pool}: YES if the protocol fees it booked on its wrapped-SOL side reach 20.000000000 SOL by the deadline`,
    );
    expect(await say(K.ClmmFeesAtLeast, 3n * P.SOL)).toContain(
      `ClmmFeesAtLeast of CLMM pool ${pool}: YES if the fees it charged on its wrapped-SOL side reach 3.000000000 SOL by the deadline`,
    );
    const [config] = await addresses(1);
    expect(await say(K.DbcGraduatedWithin, 3_600n, { curveConfig: config })).toContain(
      `DbcGraduatedWithin of Meteora curve ${pool}: YES if it completes within 3600 seconds of its launch (the deadline is the window's end)`,
    );
  });
});
