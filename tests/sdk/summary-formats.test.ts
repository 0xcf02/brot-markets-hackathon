/**
 * Purpose: the signed-bytes summary of `admin_set_formats` (78, QUESTION-FORMATS-SPEC 1.0.2 section 12) and what the
 *          summary refuses by the per-cluster list (read/clusters.ts): trusted on devnet only; every field said as the
 *          spec defines it, a value past a bound, a flag byte past 1 or a reserve byte that is not zero said refused, read
 *          from the bytes; only what reads the section named (since Sprint 45, P-1's copy at opening); the section built
 *          from the stored one, never from defaults it would reset. An opening of a kind no reader of the cluster opens, a
 *          kind mask with a bit the cluster refuses and a signed `ExponentChanged` are untrusted. Needs no binary.
 * Version: 0.3.1 (Sprint 46, lane qp's shared commit: kind 9 has a reader on devnet, kind 11 stands for a kind without
 *          one; 0.3.0, Sprint 45: P-1's copy reads the switch; 0.2.0, the fix round: the words without promises, the
 *          stored section, the openings, masks and reason 9)
 * Sprint:  44 (lane qw); 45; 46
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner, type Instruction } from "@solana/kit";

import * as R from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import { getFormatsSectionEncoder } from "../../packages/sdk/src/idl/generated/types";
import { FORMATS } from "./formats-sample";

const devnet = { context: { cluster: "devnet" as const } };
const mainnet = { context: { cluster: "mainnet" as const } };
const one = (ix: Instruction, options: T.SummaryOptions = devnet) => T.summarizeInstructions([ix], options).items[0];
const patched = (ix: Instruction, at: number, value: number): Instruction => {
  const data = Uint8Array.from(ix.data ?? []);
  data[at] = value;
  return { ...ix, data };
};
/** A config whose formats section is unset (its reserve all zero). */
const UNSET = { reserved: new Uint8Array(309) };
/** A config holding `section`, as the program stores it (the first 160 bytes of its reserve). */
const holding = (section: T.FormatsSectionArgs) => {
  const reserved = new Uint8Array(309);
  reserved.set(getFormatsSectionEncoder().encode(section), 0);
  return { reserved };
};

describe("the summary of admin_set_formats", () => {
  test("trusted on devnet, every field said as the spec defines it, nothing promised that nothing reads", async () => {
    const admin = await generateKeyPairSigner();
    const ix = await T.buildSetFormats({ admin, section: T.formatsSectionFrom(UNSET, FORMATS) });
    expect(ix.data?.length).toBe(161);
    const item = one(ix);
    expect([item.name, item.trusted, item.lamportsAtMost]).toEqual(["AdminSetFormats", true, 0n]);
    for (const words of [
      `As the admin ${admin.address}`,
      "of it, this build reads the Pyth-failure switch, which the three openings copy into each price campaign (kinds 0 and 8) opened after it",
      "whether the section is set, which every opening of kinds 9, 10, 11, 12, 13, 14, 15, 17 and 18 needs",
      "the public bits of kinds 9, 10, 11, 12, 13, 14, 15, 17 and 18 and of their sources (Clock, VoteStake, DammV2Fees, AmmLockedLp, ClmmFees, DbcGraduation, PepperGraduation, KaminoVaultFees, HubBurns), which a paid or credit opening of them needs",
      "since Sprint 53, the subject floors of VoteStake, DammV2Fees, AmmLockedLp, ClmmFees, DbcGraduation, PepperGraduation, KaminoVaultFees and HubBurns, each above zero for an opening of its kind, the house's too",
      "a campaign opened before keeps what it holds;",
      "since Sprint 47, a two-answer Cake's creation reads the format bits, the subject limit, and the graces and minimums it copies",
      "since Sprint 49, a pot's two openings read the set flag, the format bits, the subject and answer limits, and the graces and minimums and the fee cap they copy, and a wallet's opening of a pot needs each subject's source bit; since Sprint 50, a pot's tally, snapshot, settlements and close read none of it, only what the pot copied at its opening; the typed guess and the formats after multiple choice and ranges come with later sprints",
      "formats switched on: OverUnder, MultipleChoice, Guess",
      "public kinds (a clear bit opens only through the house paths): ClockAtLeast",
      "public sources (likewise): PythPrice, StakePoolYield",
      "the pot fee cap, Brot's fee when someone is right at most 3.00% of the entries, copied by each pot at opening",
      "the grace for price and stamp records 7200 s",
      "the grace for counter and Clock records 600 s",
      // Sprint 46's fix round (red team I4): kind 9's grace is compiled.
      "(this build's Clock campaigns, kind 9, use the compiled 300 s, which this field does not change)",
      "PythPrice US$1000",
      "Ledger US$14000",
      "at most 6 subjects and 5 answers",
      "the Pyth-failure switch (P-1) on: when on, the openings that read it copy it",
      "raises params_version",
    ])
      expect(item.text).toContain(words);
    expect(R.FORMATS_READ).toBe(true);
    expect(item.text).not.toContain("no instruction of this build reads it yet");
    expect(item.text).not.toContain("refuses it");
    expect(item.text).not.toContain("from now on");
  });

  test("not trusted on mainnet, nor when the cluster is not named", async () => {
    const ix = await T.buildSetFormats({ admin: await generateKeyPairSigner(), section: T.formatsSectionFrom(UNSET) });
    const onMainnet = one(ix, mainnet);
    expect([onMainnet.trusted, onMainnet.text]).toEqual([
      false,
      expect.stringContaining("exists only in the devnet build"),
    ]);
    const unnamed = one(ix, {});
    expect(unnamed.trusted).toBe(false);
    expect(unnamed.text).toContain("the summary was not told the cluster");
  });

  test("a value past its bound, a flag past 1 and a reserve byte are said refused", async () => {
    const admin = await generateKeyPairSigner();
    const over = T.formatsSectionFrom(UNSET, { feeCapBps: 600, maxAnswers: 9 });
    const text = one(await T.buildSetFormats({ admin, section: over })).text;
    expect(text).toContain("at most 6.00% of the entries, copied by each pot at opening (outside its bound");
    expect(text).toContain("9 answers (outside its bound");
    const base = await T.buildSetFormats({ admin, section: T.formatsSectionFrom(UNSET) });
    expect(one(base).text).toContain("the Pyth-failure switch (P-1) off");
    expect(one(base).text).toContain("PythPrice zero (refuses the source)");
    expect(one(patched(base, 146, 2)).text).toContain("byte 2 (outside its bound");
    expect(one(patched(base, 1, 0)).text).toContain("the section not set (outside its bound");
    expect(one(patched(base, 160, 1)).text).toContain("its reserve is not zero (outside its bound");
    const bits = T.formatsSectionFrom(UNSET, { publicKinds: 1 << 3, formatsEnabled: 1 << 9 });
    const words = one(await T.buildSetFormats({ admin, section: bits })).text;
    expect(words).toContain("the house paths): bit 3 (outside its bound");
    expect(words).toContain("formats switched on: bit 9 (outside its bound");
  });

  test("the section starts from the stored one: a change never resets the fields it does not name (red team L-5)", () => {
    const stored = T.formatsSectionFrom(UNSET, FORMATS);
    expect(T.storedFormats(UNSET)).toBeNull();
    const next = T.formatsSectionFrom(holding(stored), { feeCapBps: 400 });
    const plain = (s: T.FormatsSectionArgs) => ({
      ...s,
      reserved: [...s.reserved],
      subjectFloorsUsd: s.subjectFloorsUsd.map(BigInt),
    });
    expect(plain(next)).toEqual(plain({ ...stored, feeCapBps: 400 }));
    // Unset, it starts fail closed: every format off, nothing public, no floor, P-1 off.
    expect(T.formatsSectionFrom(UNSET, { maxSubjects: 4 })).toMatchObject({
      sectionSet: true,
      formatsEnabled: 0,
      publicKinds: 0,
      publicSources: 0,
      priceFailureHouse: false,
      maxSubjects: 4,
    });
    // A stored section with a reserve byte set reads unset, as the program reads it (`formats_section_reserve`).
    const dirty = holding(stored);
    dirty.reserved[159] = 1;
    expect(T.storedFormats(dirty)).toBeNull();
  });
});

describe("what the summary refuses by the cluster's list", () => {
  const opening = async (kind: number) => {
    const creator = await generateKeyPairSigner();
    const args = { id: 7n, kind, direction: 0, feedId: new Uint8Array(32), target: 5n, deadlineAt: 1_800_000_000n };
    const full = { ...args, tier: 1, maxLamports: 1n, epoch: 0n, expectedParamsVersion: 1 };
    const metricAccount = R.readsFeed(kind) ? undefined : creator.address;
    return T.buildOpenCampaign({ creator, args: full, metricAccount });
  };

  test("an opening of a kind no reader opens: kind 6 retired, kind 16, kind 8 on mainnet", async () => {
    const retired = one(await opening(R.ReaderKind.CheckinMirror));
    expect([retired.trusted, retired.text]).toEqual([
      false,
      expect.stringContaining("CheckinMirror (kind 6) is retired"),
    ]);
    // Sprint 46: kinds 9 and 10 have their readers on devnet, Sprint 53's kinds 11 to 14 and Sprint 54's 15, 17 and 18 too, so kind 16 stands for the kinds still without one.
    for (const options of [devnet, mainnet, {}]) {
      const pepper = one(await opening(R.ReaderKind.KaminoReserveFeesAtLeast), options);
      expect([pepper.trusted, pepper.text]).toEqual([
        false,
        expect.stringContaining("opens KaminoReserveFeesAtLeast (kind 16)"),
      ]);
    }
    const clock = one(await opening(R.ReaderKind.ClockAtLeast), mainnet);
    expect([clock.trusted, clock.text]).toEqual([false, expect.stringContaining("opens ClockAtLeast (kind 9)")]);
    const close = await opening(R.ReaderKind.PriceAtClose);
    expect(one(close, mainnet).text).toContain("no reader of the mainnet build opens PriceAtClose");
    for (const options of [devnet, {}]) expect(one(close, options).text).not.toContain("no reader of");
  });

  test("a kind mask with a bit the cluster refuses, and a signed ExponentChanged, are untrusted", async () => {
    const admin = await generateKeyPairSigner();
    const eleven = await T.buildSetSwitches({ admin, switches: { kindsEnabled: 1 | (1 << 16), featuresEnabled: 0 } });
    expect(one(eleven, mainnet).text).toContain("the kind mask sets bits 65536");
    expect(one(eleven, {}).trusted).toBe(false);
    const onDevnet = one(eleven, devnet);
    expect([onDevnet.trusted, onDevnet.text]).toEqual([
      true,
      expect.stringContaining("KaminoReserveFeesAtLeast (no reader in this"),
    ]);
    const void9 = await T.buildTeamVoidCampaign({
      teamMember: admin,
      campaign: admin.address,
      reason: R.VoidReason.ExponentChanged,
      noteHash: new Uint8Array(32),
    });
    expect(one(void9).trusted).toBe(false);
  });
});

describe("the kind masks' words since the builds differ", () => {
  test("on devnet: the retired kind and the kinds no reader opens yet; a bit past every kind refused on both", async () => {
    const admin = await generateKeyPairSigner();
    const kinds = (1 << 0) | (1 << 6) | (1 << 9) | (1 << 19);
    const ix = await T.buildSetSwitches({ admin, switches: { kindsEnabled: kinds, featuresEnabled: 0 } });
    expect(one(ix).text).toContain(
      "PriceTouch, CheckinMirror (retired: no build opens it), ClockAtLeast, CakeAnswer, read by every opening after it",
    );
    const twenty = await T.buildSetSwitches({ admin, switches: { kindsEnabled: 1 << 20, featuresEnabled: 0 } });
    for (const options of [devnet, mainnet])
      expect(one(twenty, options).text).toContain("the kind mask sets bits 1048576");
  });
});
