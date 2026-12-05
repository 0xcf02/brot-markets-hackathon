/**
 * Purpose: every pot move's token tail as the SDK builds it, against the binary (red team M1, coordinator H1; the fix
 *          round's sweep): a join, a voucher join and an added prize on a SOL pot and on a USDC pot, each built by the SDK
 *          and sent to LiteSVM, the summary trusting the very instruction the program accepts (on a pot the screen read as
 *          USDC, or as SOL), and a join built for the other currency refused by both, a prize and a voucher join by the summary. Needs the SBF build.
 *          Filter: `bun test tests/ -t "every pot move's tail"`.
 * Version: 0.1.1 (a prize's and a voucher join's refusal at the summary)
 * Sprint:  49 (lane qw, the fix round)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner } from "@solana/kit";

import * as R from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import * as P from "../brot/program";
import { version } from "../brot/p1-support";
import { entryOf } from "../brot/questions-pot-flow";
import { ask, openPot, potWorld, readPot } from "../brot/questions-pot-kit";
import { expectError, expectOk, fundedWallet, send, type World } from "../brot/setup";
import { fundUsdc, USD, usdcBaker } from "../brot/usdc-support";

const raw = (w: World, at: string) => {
  const a = w.client.svm.getAccount(at as never);
  return { owner: a.exists ? (a.programAddress as string) : "", data: new Uint8Array(a.exists ? a.data : []) };
};

describe("every pot move's tail", () => {
  test("a join, a voucher join and a prize, in SOL and in USDC: built, trusted and accepted", async () => {
    const w = await potWorld();
    const sol = await openPot(w, ask(w));
    const usdc = await openPot(w, ask(w, { usdc: true, orderDesc: 1 }));
    expectOk(sol.sent);
    expectOk(usdc.sent);
    const pots = new Map([
      [sol.pot as string, R.decodePot(raw(w, sol.pot))],
      [usdc.pot as string, R.decodePot(raw(w, usdc.pot))],
    ]);
    const summarize = (ix: Parameters<typeof T.summarizeInstructions>[0][number]) =>
      T.summarizeInstructions([ix], { context: { cluster: "devnet", pots } }).items[0]!;
    const send1 = async (ix: Parameters<typeof T.summarizeInstructions>[0][number]) => {
      expect(summarize(ix).trusted).toBe(true);
      expectOk(await send(w, [ix]));
    };
    const joiner = await usdcBaker(w);
    const guards = { baker: joiner, minReturnBps: 0, expectedEntryTotal: 0n, joinIndex: 0 };
    await send1(await T.buildPotJoin({ ...guards, pot: sol.pot, answer: 0, amount: P.SOL }));
    await send1(await T.buildPotJoin({ ...guards, pot: usdc.pot, answer: 0, amount: 25n * USD, usdc: w.usdc }));
    // The prize: a sponsor in SOL, one in USDC.
    const rules = await version(w);
    const sponsor = await fundedWallet(w, 1_000n);
    const prize = { usd: 500n, maxLamports: 1n << 62n, expectedParamsVersion: rules };
    await send1(await T.buildPotAddPrize({ sponsor, pot: sol.pot, ...prize }));
    const holder = await usdcBaker(w);
    await send1(
      await T.buildPotAddPrize({ sponsor: holder, pot: usdc.pot, ...prize, maxLamports: 500n * USD, usdc: w.usdc }),
    );
    // The vouchers: one baker, two loaded vouchers (nonce 0 in SOL, 1 in USDC), one answer each.
    await fundUsdc(w, w.voucherAuthority.address, 1_000n * USD);
    const loaded = (nonce: bigint, lamports: bigint, usdcToo = false) =>
      T.buildVoucherLoad({
        loader: w.voucherAuthority,
        baker: w.baker.address,
        lamports,
        nonce,
        ...(usdcToo ? { usdc: w.usdc } : {}),
      });
    expectOk(await send(w, [await loaded(0n, 2n * P.SOL)]));
    expectOk(await send(w, [await loaded(1n, 20n * USD, true)]));
    const entry = async (pot: string, answer: number) =>
      (await entryOf(w, pot as never, w.baker.address, answer)).total;
    const spend = { baker: w.baker, minReturnBps: 0, loader: w.voucherAuthority.address, joinIndex: 0 };
    await send1(
      await T.buildPotVoucherJoin({
        ...spend,
        pot: sol.pot,
        answer: 1,
        nonce: 0n,
        expectedEntryTotal: await entry(sol.pot, 1),
      }),
    );
    await send1(
      await T.buildPotVoucherJoin({
        ...{ ...spend, pot: usdc.pot, answer: 1, nonce: 1n, usdc: w.usdc },
        expectedEntryTotal: await entry(usdc.pot, 1),
      }),
    );
    expect(readPot(w, sol.pot).join_count).toBe(2);
    expect(readPot(w, usdc.pot).join_count).toBe(2);
  });

  test("a move built for the other currency is refused by the summary and by the program", async () => {
    const w = await potWorld();
    const sol = await openPot(w, ask(w));
    const usdc = await openPot(w, ask(w, { usdc: true, orderDesc: 1 }));
    expectOk(sol.sent);
    expectOk(usdc.sent);
    const pots = new Map([
      [sol.pot as string, R.decodePot(raw(w, sol.pot))],
      [usdc.pot as string, R.decodePot(raw(w, usdc.pot))],
    ]);
    const trusted = (ix: Parameters<typeof T.summarizeInstructions>[0][number]) =>
      T.summarizeInstructions([ix], { context: { cluster: "devnet", pots } }).items[0]!.trusted;
    const joiner = await usdcBaker(w);
    const guards = { baker: joiner, minReturnBps: 0, expectedEntryTotal: 0n, joinIndex: 0, answer: 0 };
    const solWithTail = await T.buildPotJoin({ ...guards, pot: sol.pot, amount: P.SOL, usdc: w.usdc });
    const usdcNoTail = await T.buildPotJoin({ ...guards, pot: usdc.pot, amount: 25n * USD });
    expect([trusted(solWithTail), trusted(usdcNoTail)]).toEqual([false, false]);
    expectError(await send(w, [solWithTail]), "TokenTailNotExpected");
    expectError(await send(w, [usdcNoTail]), "TokenTailMissing");
    // A prize and a voucher join built for the other currency: refused by the summary (the program's refusal of each is
    // the join's `TokenTailNotExpected` / `TokenTailMissing` above; these two are held at the summary only).
    const prize = { sponsor: joiner, usd: 500n, maxLamports: 500n * USD, expectedParamsVersion: await version(w) };
    const voucher = { baker: joiner, minReturnBps: 0, loader: w.voucherAuthority.address, joinIndex: 0, nonce: 0n };
    expect([
      trusted(await T.buildPotAddPrize({ ...prize, pot: sol.pot, usdc: w.usdc })),
      trusted(await T.buildPotAddPrize({ ...prize, pot: usdc.pot })),
      trusted(
        await T.buildPotVoucherJoin({ ...voucher, pot: sol.pot, answer: 0, expectedEntryTotal: 0n, usdc: w.usdc }),
      ),
      trusted(await T.buildPotVoucherJoin({ ...voucher, pot: usdc.pot, answer: 0, expectedEntryTotal: 0n })),
    ]).toEqual([false, false, false, false]);
    const stranger = await generateKeyPairSigner();
    expect(trusted(await T.buildPotJoin({ ...guards, baker: stranger, pot: usdc.pot, amount: 1n, usdc: w.usdc }))).toBe(
      true,
    );
  });
});
