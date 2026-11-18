/**
 * Purpose: the signed-bytes summary of `admin_set_formats` (78, QUESTION-FORMATS-SPEC 1.0.2 section 12) and of the kind
 *          masks since the builds differ (read/clusters.ts): trusted on devnet only, every field said with its bound,
 *          a value past a bound, a flag byte past 1 or a reserve byte that is not zero said refused, read from the very
 *          bytes; the switches' kind bits named by `ReaderKind`, the retired kind and the devnet build's own said so.
 *          Needs no binary.
 * Version: 0.1.0
 * Sprint:  44 (lane qw)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner, type Instruction } from "@solana/kit";

import * as T from "@brot/sdk/tx";

import { FORMATS } from "./formats-sample";

const devnet = { context: { cluster: "devnet" as const } };
const one = (ix: Instruction, options = devnet) => T.summarizeInstructions([ix], options).items[0];
/** The instruction with one byte of its data replaced. */
const patched = (ix: Instruction, at: number, value: number): Instruction => {
  const data = Uint8Array.from(ix.data ?? []);
  data[at] = value;
  return { ...ix, data };
};

describe("the summary of admin_set_formats", () => {
  test("trusted on devnet, every field in words", async () => {
    const admin = await generateKeyPairSigner();
    const ix = await T.buildSetFormats({ admin, section: T.formatsSection(FORMATS) });
    expect(ix.data?.length).toBe(161);
    const item = one(ix);
    expect([item.name, item.trusted, item.lamportsAtMost]).toEqual(["AdminSetFormats", true, 0n]);
    for (const words of [
      `As the admin ${admin.address}`,
      "the section set",
      "formats on: OverUnder, MultipleChoice, Guess",
      "kinds any wallet may open: ClockAtLeast",
      "sources any wallet may read: PythPrice, StakePoolYield",
      "Brot's fee in a pot at most 3.00% of the entries when someone is right",
      "price and stamp records within 7200 s",
      "counter and Clock records within 600 s",
      "PythPrice US$1000",
      "Ledger US$14000",
      "at most 6 subjects and 5 answers",
      "the Pyth-failure switch on",
      "raises params_version",
    ])
      expect(item.text).toContain(words);
    expect(item.text).not.toContain("refuses it");
  });

  test("not trusted on mainnet, nor when the cluster is not named", async () => {
    const ix = await T.buildSetFormats({ admin: await generateKeyPairSigner(), section: T.formatsSection() });
    const mainnet = one(ix, { context: { cluster: "mainnet" } } as never);
    expect([mainnet.trusted, mainnet.text]).toEqual([
      false,
      expect.stringContaining("exists only in the devnet build"),
    ]);
    const unnamed = one(ix, {} as never);
    expect(unnamed.trusted).toBe(false);
    expect(unnamed.text).toContain("the summary was not told the cluster");
  });

  test("a value past its bound, a flag past 1 and a reserve byte are said refused", async () => {
    const admin = await generateKeyPairSigner();
    const over = await T.buildSetFormats({ admin, section: T.formatsSection({ feeCapBps: 600, maxAnswers: 9 }) });
    const text = one(over).text;
    expect(text).toContain("at most 6.00% of the entries when someone is right (outside its bound");
    expect(text).toContain("9 answers (outside its bound");
    const base = await T.buildSetFormats({ admin, section: T.formatsSection() });
    expect(one(base).text).toContain("the Pyth-failure switch off");
    expect(one(base).text).toContain("PythPrice refused (no floor set)");
    expect(one(patched(base, 146, 2)).text).toContain("byte 2 (outside its bound");
    expect(one(patched(base, 1, 0)).text).toContain("the section not set (outside its bound");
    expect(one(patched(base, 160, 1)).text).toContain("its reserve is not zero (outside its bound");
    const bits = await T.buildSetFormats({
      admin,
      section: T.formatsSection({ publicKinds: 1 << 3, formatsEnabled: 1 << 9 }),
    });
    expect(one(bits).text).toContain("kinds any wallet may open: bit 3 (outside its bound");
    expect(one(bits).text).toContain("formats on: bit 9 (outside its bound");
  });
});

describe("the kind masks' words since the builds differ", () => {
  test("the retired kind, the devnet build's kinds and a bit past every kind", async () => {
    const admin = await generateKeyPairSigner();
    const kinds = (1 << 0) | (1 << 6) | (1 << 9) | (1 << 19) | (1 << 20);
    const ix = await T.buildSetSwitches({ admin, switches: { kindsEnabled: kinds, featuresEnabled: 0 } });
    const text = one(ix).text;
    expect(text).toContain(
      "PriceTouch, CheckinMirror (retired: no build opens it), ClockAtLeast (the devnet build's: the mainnet program refuses it), CakeAnswer (the devnet build's: the mainnet program refuses it), kind 20 (no such kind: the program refuses it)",
    );
  });
});
