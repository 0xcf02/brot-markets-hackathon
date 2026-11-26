/**
 * Purpose: what lane qp's fix round changed for the SDK (Sprint 51, lane qw's fix round, item 2): a forged measure is never a touch
 *          (`raceEarliest` counts a subject only on a non-zero `event_at`); a plain baseline or measure is refused by the builder on a
 *          race (a percent race's baseline excepted) and on F9, and the summary says the program refuses it; a touch of more or fewer
 *          than one subject is named `BadInstructionData`; `CakeRecorded` decodes at both lengths (447 and 455 bytes) and one
 *          undecodable event never drops the others of its transaction; a voucher join on a race passes the race's accounts after
 *          the listed slots and before the token tail; the route's race view refuses a touch of minute 0. Needs no binary.
 *          Filter: `bun test tests/ -t "lane qp's fix round"`.
 * Version: 0.1.0
 * Sprint:  51 (lane qw, the fix round)
 */
import { describe, expect, test } from "bun:test";
import { getBase58Decoder, generateKeyPairSigner, type Address } from "@solana/kit";

import * as R from "@brot/sdk/read";
import { PotRaceViewSchema } from "@brot/sdk/schemas";
import * as T from "@brot/sdk/tx";

import { getCakeRecordedEncoder } from "../../packages/sdk/src/idl/generated/types/cakeRecorded";
import * as P from "../brot/program";
import { cakeOfNew } from "../site/pot-new-fixtures";

const E8 = 100_000_000n;
const fresh = async () => (await generateKeyPairSigner()).address;
const devnet = { cluster: "devnet" as const };

const race = (field = 0) =>
  cakeOfNew({
    format: R.Format.Race,
    symbols: ["Crypto.BTC/USD", "Crypto.SOL/USD"],
    answers: 3,
    field,
    targets: field === 1 ? [1_000n, 1_000n] : [100_000n * E8, 140n * E8],
  });
const when = () => cakeOfNew({ format: R.Format.When, symbols: ["Crypto.SOL/USD"], clock: true, answers: 3 });
const measureBit = R.recordBit(0, "measure");

describe("lane qp's fix round in the SDK", () => {
  test("a forged measure is never a touch: a subject counts only with a non-zero event_at", () => {
    const cake = { ...race(), recorded: measureBit, bookClosesAt: 1n };
    const forged = { ...cake, records: cake.records.map((r, i) => (i === 0 ? { ...r, eventAt: 0n } : r)) };
    expect(R.raceEarliest(forged)).toBeNull();
    // After the book closes a race nobody touched is "none"; the forged measure does not win it.
    expect(R.raceVerdict(forged, forged.content.deadlineAt)).toEqual({ kind: "Winners", mask: 1 << 2 });
    const real = { ...cake, records: cake.records.map((r, i) => (i === 0 ? { ...r, eventAt: 1_800_000_060n } : r)) };
    expect(R.raceEarliest(real)).toEqual({ at: 1_800_000_060n, mask: 1 });
  });

  test("a plain baseline or measure is refused by the builder on a race and on F9, a percent race's baseline excepted", async () => {
    const pot = await P.potPda(Uint8Array.from({ length: 32 }, (_, i) => i + 7));
    const proof = await fresh();
    const build = (cake: ReturnType<typeof race>, what: "baseline" | "measure") =>
      T.buildPotRecord({ pot, cake, what, subjects: [0], proofs: [proof] });
    await expect(build(race(0), "baseline")).rejects.toThrow("BadInstructionData");
    await expect(build(race(0), "measure")).rejects.toThrow("BadInstructionData");
    await expect(build(race(1), "measure")).rejects.toThrow("BadInstructionData");
    await expect(build(when(), "baseline")).rejects.toThrow("BadInstructionData");
    await expect(build(when(), "measure")).rejects.toThrow("BadInstructionData");
    // A percent race's baseline is its own record: built.
    expect((await build(race(1), "baseline")).data?.[1]).toBe(0);
    // Other formats keep their plain records.
    const count = cakeOfNew({ format: R.Format.HowMany, answers: 3 });
    expect((await build(count, "measure")).data?.[1]).toBe(1);
  });

  test("the summary says the program refuses a plain record there, and names BadInstructionData for a touch of two subjects", async () => {
    const pot = await P.potPda(Uint8Array.from({ length: 32 }, (_, i) => i + 9));
    const seat = await P.potCakePda(pot);
    const proof = await fresh();
    const cake = race(0);
    const ix = await T.buildCakeRecord({ owner: pot, pot: true, what: "measure", subjects: [0], accounts: [proof] });
    const context = { ...devnet, cakes: new Map([[seat as string, cake]]) };
    const refused = T.summarizeInstructions([ix], { context }).items[0]!;
    expect([refused.trusted, refused.text]).toEqual([false, expect.stringContaining("refuses a plain baseline")]);
    // Without the Cake the bytes cannot name the format: trusted as a record, the sentence says the program may refuse it.
    const said = T.summarizeInstructions([ix], { context: devnet }).items[0]!;
    expect(said.trusted).toBe(true);
    expect(said.text).toContain("refuses it on a question that records touches or a Clock crossing");
    const one = await T.buildCakeRecord({
      owner: pot,
      pot: true,
      what: "touch",
      subjects: [0],
      accounts: [proof],
      at: 60n,
    });
    const data = Uint8Array.from(one.data!);
    data[2] = 0b11;
    const bad = T.summarizeInstructions([{ ...one, data }], { context: devnet }).items[0]!;
    expect([bad.trusted, bad.text]).toEqual([false, expect.stringContaining("(BadInstructionData)")]);
  });

  test("CakeRecorded decodes at both lengths, and an undecodable one drops no other event of its transaction", () => {
    const body = {
      cake: P.SOL_USD_ACCOUNT,
      owner: P.SOL_USD_ACCOUNT,
      seq: 7n,
      what: 3,
      subjects: 1,
      recorded: 1,
      values: Array.from({ length: 10 }, (_, i) => BigInt(i)),
      slots: Array.from({ length: 10 }, (_, i) => BigInt(i + 1)),
      times: Array.from({ length: 10 }, (_, i) => BigInt(i + 2)),
      exponents: Array.from({ length: 10 }, () => -8),
      infoAt: 1_800_000_060n,
      bookClosesAt: 1_800_000_180n,
    };
    const full = Uint8Array.from([R.EVENT_IX_TAG, 50, ...getCakeRecordedEncoder().encode(body)]);
    expect(full.length - 2).toBe(455);
    const old = full.slice(0, full.length - 8);
    expect(old.length - 2).toBe(447);
    const [a, b] = [R.decodeEventData(full), R.decodeEventData(old)];
    expect([a?.name, b?.name]).toEqual(["CakeRecorded", "CakeRecorded"]);
    expect((a!.data as { bookClosesAt: bigint | null }).bookClosesAt).toBe(1_800_000_180n);
    expect((b!.data as { bookClosesAt: bigint | null }).bookClosesAt).toBeNull();
    const plain = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x));
    expect(plain({ ...(b!.data as object), bookClosesAt: 1_800_000_180n })).toBe(plain(a!.data));
    // Any other length is still no event.
    expect(R.decodeEventData(full.slice(0, full.length - 3))).toBeNull();
    // One undecodable event in a transaction: the others are still read.
    const b58 = getBase58Decoder();
    const inner = (data: Uint8Array) => ({ programIdIndex: 0, accounts: [1], data: b58.decode(data) });
    const tx: R.RpcTransaction = {
      slot: 5n,
      blockTime: 9n,
      transaction: { signatures: ["sig"], message: { accountKeys: [R.PROGRAM_ID, R.EVENT_AUTHORITY] } },
      meta: {
        err: null,
        innerInstructions: [{ index: 0, instructions: [inner(old), inner(full.slice(0, 40)), inner(full)] }],
      },
    };
    expect(R.decodeTransactionEvents(tx).map((e) => e.key.innerIndex)).toEqual([0, 2]);
  });

  test("a voucher join on a race passes the race's accounts after the listed slots, before the token tail", async () => {
    const [baker, loader, mint, x, y] = [
      await generateKeyPairSigner(),
      await fresh(),
      await fresh(),
      await fresh(),
      await fresh(),
    ];
    const pot = await P.potPda(Uint8Array.from({ length: 32 }, (_, i) => i + 11));
    const ask = { baker, pot, answer: 0, minReturnBps: 0, expectedEntryTotal: 0n, joinIndex: 0, nonce: 3n, loader };
    const listed = (await T.buildPotVoucherJoin(ask)).accounts!.length;
    const ix = await T.buildPotVoucherJoin({ ...ask, lockAccounts: [x, y], usdc: { mint } });
    const after = ix.accounts!.slice(listed).map((m) => [m.address, m.role]);
    expect(after).toEqual([
      [x, 0],
      [y, 0],
      [P.SPL_TOKEN_PROGRAM_ID, 0],
      [mint, 0],
      [await R.vaultTokenAddress(pot), 1],
      [await T.ataAddress(baker.address, mint), 1],
      [await R.vaultTokenAddress(await P.voucherPda(baker.address, 3n)), 1],
    ] as [Address, number][]);
  });

  test("a race join's price accounts are derived from the Cake the screen read, never trusted from the caller", async () => {
    const baker = await generateKeyPairSigner();
    const pot = await P.potPda(Uint8Array.from({ length: 32 }, (_, i) => i + 13));
    const seat = await P.potCakePda(pot);
    const cake = race(0);
    const lock = await R.raceJoinAccounts(cake);
    expect(lock).toHaveLength(2);
    const join = (accounts: Address[]) =>
      T.buildPotJoin({
        baker,
        pot,
        answer: 0,
        minReturnBps: 0,
        expectedEntryTotal: 0n,
        joinIndex: 0,
        amount: 1_000_000_000n,
        lockAccounts: accounts,
      });
    const said = async (accounts: Address[], context: object) =>
      T.summarizeInstructions([await join(accounts)], { context }).items[0]!;
    const withCake = { ...devnet, cakes: new Map([[seat as string, cake]]) };
    const ok = await said(lock as Address[], withCake);
    expect(ok.trusted).toBe(true);
    expect(ok.text).toContain(`reading the price accounts ${lock.join(", ")}`);
    expect(ok.text).toContain("within the join buffer of its target");
    // Another account, the right ones swapped, or the Cake not read: not trusted.
    expect((await said([lock[0]!, await fresh()] as Address[], withCake)).trusted).toBe(false);
    expect((await said([lock[1]!, lock[0]!] as Address[], withCake)).trusted).toBe(false);
    expect((await said(lock as Address[], devnet)).trusted).toBe(false);
    // A pot that is no race names no price account, and one passed is not trusted.
    const count = {
      ...devnet,
      cakes: new Map([[seat as string, cakeOfNew({ format: R.Format.HowMany, answers: 3 })]]),
    };
    expect((await said([lock[0]!] as Address[], count)).trusted).toBe(false);
  });

  test("the route's race view refuses a touch of minute 0: a forged measure is never drawn as a touch", () => {
    const view = (minute: string) => ({
      kind: "race",
      hold_secs: 600,
      book_closes_at: "1800000900",
      first_touch_minute: minute,
      subjects: [
        {
          subject: 0,
          direction: "up",
          target: { kind: "price", value: "1" },
          touch: { minute, price: "1", exponent: -8, slot: "1", recorded_slot: "2" },
          replaced: [],
        },
      ],
    });
    const good = PotRaceViewSchema.parse(view("1800000060"));
    expect([good.first_touch_minute, good.subjects[0]!.touch?.minute]).toEqual(["1800000060", "1800000060"]);
    const forged = PotRaceViewSchema.parse(view("0"));
    expect([forged.first_touch_minute, forged.subjects[0]!.touch]).toEqual([null, null]);
  });
});
