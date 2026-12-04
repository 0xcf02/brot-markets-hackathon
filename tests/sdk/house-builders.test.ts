/**
 * Purpose: the SDK's builders and signed-bytes summary for Sprint 54's kinds 12 (`AmmLockedLpAtLeast`), 15 (`PepperGraduated`), 17 (`KaminoVaultFeesAtLeast`) and 18
 *          (`HubBurnedAtLeast`) (QUESTION-FORMATS-SPEC 1.0.8 sections 3.3, 5.3 and 7.9): none of the three takes a config account after the
 *          listed slots (so one is refused by the builder and the summary does not trust it), each opens with the operators' trailer
 *          like any kind of 9 to 18, and the summary says the question in words. Kind 16 (a Kamino reserve's fees) stays closed: its
 *          builder still encodes the byte, the program refuses it, and the cluster lists omit it. Needs no binary.
 *          Filter: `bun test tests/ -t "kinds 15, 17 and 18 in the builders"`.
 * Version: 0.1.0
 * Sprint:  54 (lane qw)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner, getAddressEncoder, type Address, type Instruction } from "@solana/kit";

import * as R from "@brot/sdk/read";
import { clusterReadsKind, EXPANSION_READERS, ReaderKind } from "@brot/sdk/read";
import { what } from "../../packages/sdk/src/tx/summary-what";
import * as T from "@brot/sdk/tx";

import * as P from "../brot/program";

const ZERO_KEY = "11111111111111111111111111111111" as Address;

const K = ReaderKind;
const FIXED = 79 + 1;
const addresses = async (n: number): Promise<Address[]> =>
  Promise.all(Array.from({ length: n }, async () => (await generateKeyPairSigner()).address));
const itemOf = (ix: Instruction) => T.summarizeInstructions([ix]).items[0];
const ask = (kind: number, target: bigint) => ({
  id: 21n + BigInt(kind),
  kind,
  target,
  deadlineAt: 2_000_000_000n,
  expectedParamsVersion: 0,
});
const HOUSE_KINDS = [K.AmmLockedLpAtLeast, K.PepperGraduated, K.KaminoVaultFeesAtLeast, K.HubBurnedAtLeast];

describe("kinds 12, 15, 17 and 18 in the builders", () => {
  test("no config account: the builders refuse one, the plain opening has none, and the summary does not trust an extra", async () => {
    const [creator, opener] = await Promise.all([generateKeyPairSigner(), generateKeyPairSigner()]);
    const [pool, config] = await addresses(2);
    for (const kind of HOUSE_KINDS) {
      const free = ask(kind, 24n * P.SOL);
      const paid = { ...free, tier: P.Tier.Loaf, maxLamports: 9n * P.SOL };
      await expect(
        T.buildOpenCampaign({ creator, args: paid, metricAccount: pool, curveConfig: config }),
      ).rejects.toThrow("only DbcGraduated and DbcGraduatedWithin");
      const house = await T.buildHouseOpenCampaign({ opener, args: free, metricAccount: pool });
      expect(house.accounts!.length).toBe(10);
      expect(itemOf(house).trusted).toBe(true);
      const extra = [...house.accounts!, { address: config, role: house.accounts![0]!.role }];
      expect(itemOf({ ...house, accounts: extra }).trusted).toBe(false);
      expect(T.kindAccountCount(kind)).toBe(0);
    }
  });

  test("the operators' trailer rides all three and is said in the summary; kind 16 and kind 19 take none beyond what the builder allows", async () => {
    const opener = await generateKeyPairSigner();
    const [pool, a, b] = await addresses(3);
    const enc = (k: Address) => getAddressEncoder().encode(k) as Uint8Array;
    for (const kind of HOUSE_KINDS) {
      const args = ask(kind, 24n * P.SOL);
      const plain = await T.buildHouseOpenCampaign({ opener, args, metricAccount: pool });
      expect(plain.data!.length).toBe(FIXED);
      const two = await T.buildHouseOpenCampaign({ opener, args, metricAccount: pool, operators: [a, b] });
      expect(Uint8Array.from(two.data!.slice(FIXED))).toEqual(Uint8Array.from([...enc(a), ...enc(b)]));
      const item = itemOf(two);
      expect(item.trusted).toBe(true);
      // The keys by SLOT, with no role and no name beside them (Sprint 55, privacy review L1): the program does not say which slot is which.
      expect(item.text).toContain(`names operator 1 ${a} and operator 2 ${b}, refused at every entry`);
      expect(item.text).not.toContain(`${a} (`);
      expect(item.text).not.toContain(`${b} (`);
      const second = itemOf(
        await T.buildHouseOpenCampaign({ opener, args, metricAccount: pool, operators: [ZERO_KEY, b] }),
      );
      expect(second.text).toContain(`names operator 2 ${b}, refused at every entry`);
    }
    expect(T.kindMayNameOperators(K.KaminoReserveFeesAtLeast)).toBe(true);
    expect(T.kindMayNameOperators(K.CakeAnswer)).toBe(false);
  });

  test("the summary says each question in words, with the units the target is in", async () => {
    const opener = await generateKeyPairSigner();
    const [pool] = await addresses(1);
    const say = async (kind: number, target: bigint) =>
      itemOf(await T.buildHouseOpenCampaign({ opener, args: ask(kind, target), metricAccount: pool })).text;
    expect(await say(K.AmmLockedLpAtLeast, 5_000_000n)).toContain(
      `AmmLockedLpAtLeast of Meteora AMM pool ${pool}: YES if the LP it holds locked reaches 5000000 LP units by the deadline`,
    );
    expect(await say(K.PepperGraduated, 24n * P.SOL)).toContain(
      `PepperGraduated of pepper curve ${pool}: YES if the curve graduates by the deadline (threshold 24.000000000 SOL)`,
    );
    expect(await say(K.KaminoVaultFeesAtLeast, 1_100n)).toContain(
      `KaminoVaultFeesAtLeast of Kamino vault ${pool}: YES if the performance fees it charged reach 1100 of its token's smallest units by the deadline`,
    );
    expect(await say(K.HubBurnedAtLeast, 2_000_000n)).toContain(
      `HubBurnedAtLeast of hub burn counter ${pool}: YES if the tokens it burned reach 2000000 of the token's smallest units by the deadline`,
    );
  });

  test("kind 16's line says it is closed, as kind 6's says it is retired (coordinator F8); its opening is untrusted", async () => {
    const opener = await generateKeyPairSigner();
    const [pool] = await addresses(1);
    const target = {
      kind: K.KaminoReserveFeesAtLeast,
      direction: 0,
      feedId: new Uint8Array(32),
      target: 100n,
      epoch: 0n,
    };
    expect(what(target, pool, undefined)).toBe(
      `KaminoReserveFeesAtLeast (closed: no build opens it) of Kamino reserve ${pool}, target 100`,
    );
    const item = itemOf(
      await T.buildHouseOpenCampaign({ opener, args: ask(K.KaminoReserveFeesAtLeast, 100n), metricAccount: pool }),
    );
    expect(item.trusted).toBe(false);
  });

  test("kind 16 is offered nowhere: not in the formats' readers, not in the devnet list, but 15, 17 and 18 are", () => {
    expect(Object.keys(EXPANSION_READERS).map(Number)).toEqual(expect.arrayContaining([...HOUSE_KINDS]));
    expect(K.KaminoReserveFeesAtLeast in EXPANSION_READERS).toBe(false);
    for (const kind of HOUSE_KINDS) expect(clusterReadsKind("devnet", kind)).toBe(true);
    expect(clusterReadsKind("devnet", K.KaminoReserveFeesAtLeast)).toBe(false);
    for (const kind of [...HOUSE_KINDS, K.KaminoReserveFeesAtLeast])
      expect(clusterReadsKind("mainnet", kind)).toBe(false);
  });
});
