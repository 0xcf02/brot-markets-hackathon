/**
 * Purpose: the pot's builders, byte for byte (QUESTION-FORMATS-SPEC 1.0.5 sections 4.2, 4.3, 5.1 and 7.8; Sprint 49's
 *          instructions 55 to 59, 63 to 67 and 77): each SDK builder against the test kit's own encoder of the same
 *          instruction (./pot-pairs.ts; tests/brot/stubs-v5.ts `SCAFFOLD`), data and every slot with its role; the
 *          openings' other paths (a credit, a house pot with no operator); the addresses the builders derive (the pot
 *          from the question's key, an entry per answer, a join per index); what follows the listed slots (a level
 *          nothing in SOL, a USDC move's token tail (three accounts for a credit or a house opening, four for a paid
 *          one), a re-read's proofs); and the shapes a builder refuses, a live price or a lock account among them. Needs no binary.
 *          Filter: `bun test tests/ -t "the pot's builders"`.
 * Version: 0.2.0 (the fix round: the Cake at its own seed, a credit's tail of three, no live price or lock account; 0.1.0)
 * Sprint:  49 (lane qw)
 */
import { describe, expect, test } from "bun:test";
import { AccountRole, generateKeyPairSigner, type Instruction } from "@solana/kit";

import * as R from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import * as P from "../brot/program";
import { stub, stubIx } from "../brot/stubs-v5";
import { shape } from "./cake-pairs";
import { KEY, kitOf, NOTE, potSlots, QUESTION, sdkPairs49, ZERO } from "./pot-pairs";

const tail = (ix: Instruction, listed: number) => shape(ix).accounts.slice(listed);
const listed = (name: string) => stub(name).slots.length;
const fresh = async () => (await generateKeyPairSigner()).address;
const RO = AccountRole.READONLY;
const RW = AccountRole.WRITABLE;

describe("the pot's builders", () => {
  test("the eleven instructions: data and slots as the kit's", async () => {
    const who = await generateKeyPairSigner();
    const pairs = await sdkPairs49(who, await fresh());
    expect(pairs.map(([name]) => name)).toHaveLength(11);
    for (const [name, sdk, kit] of pairs) expect([name, shape(sdk)]).toEqual([name, shape(kit)]);
    expect(await R.potAddress(KEY)).toBe(await P.potPda(KEY));
  });

  test("the openings' other paths: a credit, a house pot with no operator", async () => {
    const who = await generateKeyPairSigner();
    const at = await potSlots(who.address);
    const open = { ask: QUESTION.sdk, questionKey: KEY, expectedParamsVersion: 6 };
    const credit = await T.buildPotOpen({ creator: who, ...open, tier: R.Tier.Loaf, credit: true, maxLamports: 0n });
    const creditKit = { ...QUESTION.kit(0), origin: R.Origin.Credit, tier: R.Tier.Loaf, expected_params_version: 6 };
    expect(shape(credit)).toEqual(shape(await stubIx(stub("PotOpen"), who, creditKit, at)));
    const noOps = await T.buildHousePotOpen({ opener: who, ...open });
    const noOpsKit = { ...QUESTION.kit(0), expected_params_version: 6, operators: [ZERO, ZERO] };
    expect(shape(noOps)).toEqual(shape(await stubIx(stub("HousePotOpen"), who, noOpsKit, at)));
  });

  test("after an opening's slots: nothing in SOL; in USDC a tail of four paid, three for a credit and a house pot", async () => {
    const who = await generateKeyPairSigner();
    const [mint, pot] = [await fresh(), await P.potPda(KEY)];
    const base = {
      creator: who,
      ask: QUESTION.sdk,
      questionKey: KEY,
      tier: R.Tier.Loaf,
      maxLamports: 5n,
      expectedParamsVersion: 1,
    };
    expect(tail(await T.buildPotOpen(base), listed("PotOpen"))).toEqual([]);
    const usdc = await T.buildPotOpen({ ...base, usdc: { mint } });
    const usdcKit = await stubIx(stub("PotOpen"), who, {
      ...kitOf(QUESTION.sdk, 1),
      tier: R.Tier.Loaf,
      max_lamports: 5n,
    });
    expect(shape(usdc).data).toEqual(shape(usdcKit).data);
    const vault = [
      [P.SPL_TOKEN_PROGRAM_ID, RO],
      [mint, RO],
      [await R.vaultTokenAddress(pot), RW],
    ] as unknown as [never, AccountRole][];
    // `opening.rs`: a paid opening names the payer's USDC account, a credit or a house opening does not.
    expect(tail(usdc, listed("PotOpen"))).toEqual([...vault, [await T.ataAddress(who.address, mint), RW]]);
    const credit = await T.buildPotOpen({ ...base, credit: true, maxLamports: 0n, usdc: { mint } });
    expect(tail(credit, listed("PotOpen"))).toEqual(vault);
    const house = { opener: who, ask: QUESTION.sdk, questionKey: KEY, expectedParamsVersion: 1, usdc: { mint } };
    expect(tail(await T.buildHousePotOpen(house), listed("HousePotOpen"))).toEqual(vault);
  });

  test("the joins: an entry per answer, a join per index and the token tail after the slots; a re-read's proofs", async () => {
    const who = await generateKeyPairSigner();
    const pot = await P.potPda(KEY);
    const ask = { baker: who, pot, answer: 5, minReturnBps: 9_500, expectedEntryTotal: 77n, joinIndex: 3 };
    const at = await potSlots(who.address);
    const plain = await T.buildPotJoin({ ...ask, amount: 1n });
    const plainKit = { answer: 5, min_return_bps: 9_500, expected_entry_total: 77n, amount: 1n };
    expect(shape(plain)).toEqual(shape(await stubIx(stub("PotJoin"), who, plainKit, at)));
    expect(tail(plain, listed("PotJoin"))).toEqual([]);
    const [mint, loader] = [await fresh(), await fresh()];
    const usdc = await T.buildPotJoin({ ...ask, amount: 1n, usdc: { mint } });
    expect(tail(usdc, listed("PotJoin"))).toEqual([
      [P.SPL_TOKEN_PROGRAM_ID, RO],
      [mint, RO],
      [await R.vaultTokenAddress(pot), RW],
      [await T.ataAddress(who.address, mint), RW],
    ]);
    const usdcVoucher = await T.buildPotVoucherJoin({ ...ask, nonce: 8n, loader, usdc: { mint } });
    expect(tail(usdcVoucher, listed("PotVoucherJoin")).slice(3)).toEqual([
      [await T.ataAddress(who.address, mint), RW],
      [await R.vaultTokenAddress(await P.voucherPda(who.address, 8n)), RW],
    ]);
    // Another answer is another entry; another index another join.
    const other = await T.buildPotJoin({ ...ask, answer: 6, amount: 1n, joinIndex: 0 });
    const entry = await P.potEntryPda(pot, who.address, 6);
    expect(shape(other).accounts.slice(5, 7)).toEqual([
      [entry, RW],
      [await P.potJoinPda(entry, 0), RW],
    ]);
    // The pot's Cake lies at its own seed, `["pot_cake", pot]`, in every instruction that names it.
    expect(shape(other).accounts[4]![0]).toBe(await P.potCakePda(pot));
    const [a, b] = [await fresh(), await fresh()];
    expect(tail(await T.buildPotReread({ pot, proofs: [a, b] }), listed("PotReread"))).toEqual([
      [a, RO],
      [b, RO],
    ]);
  });

  test("the shapes a builder refuses", async () => {
    const who = await generateKeyPairSigner();
    const pot = await P.potPda(KEY);
    const open = { creator: who, tier: R.Tier.Loaf, maxLamports: 1n, expectedParamsVersion: 1 };
    const refused = (ask: T.PotAsk, questionKey = KEY) => T.buildPotOpen({ ...open, ask, questionKey });
    await expect(refused(QUESTION.sdk, new Uint8Array(31))).rejects.toThrow("32 bytes");
    await expect(refused({ ...QUESTION.sdk, subjects: [] })).rejects.toThrow("1 to 10");
    const eleven = Array.from({ length: 11 }, () => QUESTION.sdk.subjects[0]!);
    await expect(refused({ ...QUESTION.sdk, subjects: eleven })).rejects.toThrow("1 to 10");
    // This build's one pair reads nothing at an opening or a join: the program refuses any account after the listed ones,
    // so no builder makes a transaction that cannot land (red team L1).
    const priced = [{ source: R.SubjectSource.PythPrice, account: pot }];
    await expect(refused({ ...QUESTION.sdk, subjects: priced })).rejects.toThrow(
      "only a question on DBC curves or on counters passes a subject account",
    );
    await expect(refused({ ...QUESTION.sdk, livePrices: [pot] })).rejects.toThrow("takes no live price list");
    await expect(refused({ ...QUESTION.sdk, values: Array(9).fill(1n) })).rejects.toThrow("at most 8 values");
    const house = { opener: who, ask: QUESTION.sdk, questionKey: KEY, expectedParamsVersion: 1 };
    await expect(T.buildHousePotOpen({ ...house, operators: [pot, pot, pot] })).rejects.toThrow("two operators");
    const voided = { teamMember: who, pot, reason: R.VoidReason.TeamOutsideCause, noteHash: NOTE.slice(1) };
    await expect(T.buildTeamPotVoid(voided)).rejects.toThrow("32 bytes");
    const stage = { teamMember: who, pot, stage: 3 as never };
    await expect(T.buildTeamPotOpenContest(stage)).rejects.toThrow("stage must be");
    const join = { baker: who, pot, minReturnBps: 0, expectedEntryTotal: 0n, joinIndex: 0, amount: 1n };
    await expect(T.buildPotJoin({ ...join, answer: 256 })).rejects.toThrow("one byte");
    // Sprint 51: a race's join passes each subject's price account after the listed slots, read-only (`lockAccounts`).
    const locked = await T.buildPotJoin({ ...join, answer: 1, lockAccounts: [pot] });
    const plain = await T.buildPotJoin({ ...join, answer: 1 });
    expect(locked.accounts).toHaveLength((plain.accounts?.length ?? 0) + 1);
    expect(locked.accounts?.at(-1)).toEqual({ address: pot, role: 0 });
    const voucher = { ...join, answer: 1, nonce: 1n, loader: pot, lockAccounts: [pot] };
    expect((await T.buildPotVoucherJoin(voucher)).accounts?.at(-1)).toEqual({ address: pot, role: 0 });
  });
});
