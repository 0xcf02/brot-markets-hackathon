/**
 * Purpose: F5 through the SDK's builders and mirrors against the binary (QUESTION-FORMATS-SPEC 1.0.5 sections 3.4, 5.1, 6.5 and
 *          7.8; Sprint 50): `preparePotOpening` prepares question 71 (ranges on a price) and 76 (ranges on an epoch's average
 *          slot time), its summary trusted with exactly the feed's own live account and no other, and each lands in LiteSVM; and
 *          a join to a Clock question is refused once E + 1 starts, in the SDK's `checkPotJoin` as in the program. Needs the SBF
 *          build. Filter: `bun test tests/ -t "F5 through the SDK"`.
 * Version: 0.2.0 (the bound parity moved to `pot-f5-bounds.test.ts`; 0.1.0)
 * Sprint:  50 (lane qw)
 */
import { afterEach, describe, expect, test } from "bun:test";
import { AccountRole, createSolanaRpc } from "@solana/kit";
import { isFailedTransaction } from "@solana/kit-plugin-litesvm";

import * as R from "@brot/sdk/read";
import { Format, SubjectSource } from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import * as P from "../brot/program";
import { onGrid } from "../brot/questions-cake-kit";
import { clockAt, E0, firstSlot } from "../brot/questions-clock-kit";
import { potWorld } from "../brot/questions-pot-kit";
import { fundedWallet } from "../brot/setup";
import { startFakeRpc, type FakeRpc } from "./fake-rpc";
import { both } from "./pot-join-both";
import { raw } from "./pot-open-both";
import { BOUNDS, cakeOf, clockPot, EPOCH_SECS, land, must, priceAsk, readClockStart } from "./pot-f5-support";

let rpc: FakeRpc | null = null;
afterEach(() => rpc?.close());

describe("F5 through the SDK", () => {
  test("question 71 is prepared with its feed's own live account, trusted, and lands; any other live account is not trusted", async () => {
    for (const usdc of [false, true]) {
      const w = await potWorld({ formats: 0b1111 });
      rpc = startFakeRpc(w);
      const client = createSolanaRpc(rpc.url);
      const currency = usdc ? R.Currency.Usdc : R.Currency.Sol;
      const a = priceAsk(w);
      const done = must(await T.preparePotOpening({ rpc: client, opener: w.creator, ask: a, path: "paid", currency }));
      expect(done.summary.trusted).toBe(true);
      expect(done.transaction.messageBytes.length + 1 + 64).toBeLessThanOrEqual(1_232);
      const ix = await T.buildPotOpen({
        creator: w.creator,
        ask: a,
        questionKey: done.check.questionKey,
        tier: R.Tier.Loaf,
        maxLamports: done.maxLamports,
        expectedParamsVersion: R.decodeGlobalConfig(raw(w, await P.configPda())!).paramsVersion,
        usdc: usdc ? { mint: R.decodeGlobalConfig(raw(w, await P.configPda())!).usdcMint } : undefined,
      });
      const live = ix.accounts![ix.accounts!.length - (usdc ? 5 : 1)]!;
      expect([live.address, live.role]).toEqual([P.SOL_USD_ACCOUNT, AccountRole.READONLY]);
      const item = (x: typeof ix) => T.summarizeInstructions([x], { context: { cluster: "devnet" } }).items[0]!;
      const swap = (address: string, role = AccountRole.READONLY) => ({
        ...ix,
        accounts: ix.accounts!.map((m, i) =>
          i === ix.accounts!.length - (usdc ? 5 : 1) ? { ...m, address, role } : m,
        ),
      });
      // The summary trusts exactly the one read-only live account, for this pair only.
      expect(item(ix).trusted).toBe(true);
      expect(item(swap(P.BTC_USD_ACCOUNT) as typeof ix).text).toContain("takes its feed's own price account");
      expect(item(swap(P.SOL_USD_ACCOUNT, AccountRole.WRITABLE) as typeof ix).trusted).toBe(false);
      const without = { ...ix, accounts: ix.accounts!.filter((_, i) => i !== ix.accounts!.length - (usdc ? 5 : 1)) };
      expect(item(without as typeof ix).trusted).toBe(false);
      expect(isFailedTransaction(await land(w, done))).toBe(false);
      const cake = cakeOf(w, await R.potCakeAddress(done.check.pot as never));
      expect([cake.format, cake.answerCount, cake.content.bounds.slice(0, 3)]).toEqual([Format.Ranges, 4, BOUNDS]);
      // The exponent is written at birth from the live account: bounds are read at it.
      expect(cake.records[0]!.exponent).toBe(-8);
      expect(R.potAnswerNames(cake)).toEqual([
        "Below US$60",
        "US$60 to under US$120",
        "US$120 to under US$240",
        "US$240 or more",
      ]);
    }
  });

  test("question 76 is prepared with no live account, trusted, and lands", async () => {
    const { w, s0 } = await clockPot();
    rpc = startFakeRpc(w);
    const client = createSolanaRpc(rpc.url);
    const clockAsk: R.PotAsk = {
      format: Format.Ranges,
      answerCount: 3,
      subjects: [{ source: SubjectSource.Clock }],
      deadlineAt: onGrid(s0 + 3n * EPOCH_SECS - 3_600n),
      epochStart: E0 + 1n,
      epochEnd: E0 + 2n,
      values: [400n, 600n],
    };
    const done = must(await T.preparePotOpening({ rpc: client, opener: w.creator, ask: clockAsk, path: "paid" }));
    expect(done.summary.trusted).toBe(true);
    expect(isFailedTransaction(await land(w, done))).toBe(false);
    const cake = cakeOf(w, await R.potCakeAddress(done.check.pot as never));
    expect([cake.content.epochStart, cake.content.epochEnd, cake.answerCount]).toEqual([E0 + 1n, E0 + 2n, 3]);
    expect(R.potAnswerNames(cake)).toEqual(["Below 400 ms", "400 ms to under 600 ms", "600 ms or more"]);
    // The next epoch has no start to read yet, and a question on the next-but-one is refused by the preparation's check.
    const late = await T.preparePotOpening({
      rpc: client,
      opener: w.creator,
      ask: { ...clockAsk, epochStart: E0 + 2n, epochEnd: E0 + 3n },
      path: "paid",
    });
    expect([late.ok, !late.ok && late.stage === "check" && late.check.refusal.errorName]).toEqual([
      false,
      "WindowOutOfRange",
    ]);
  });

  test("a join to a Clock question is refused once epoch E + 1 starts, by the SDK's mirror as by the program", async () => {
    const { w, at } = await clockPot();
    const baker = await fundedWallet(w, 100n);
    expect(await both(w, at, baker, 1, P.SOL)).toEqual({ sdk: "accepted", program: "accepted" });
    const start = readClockStart(w);
    const e1 = start + EPOCH_SECS;
    clockAt(w, { slot: firstSlot(E0 + 1n) + 10n, epoch: E0 + 1n, unix: e1 + 4n, start: e1 });
    expect(await both(w, at, baker, 1, P.SOL)).toEqual({ sdk: "accepted", program: "accepted" });
    clockAt(w, { slot: firstSlot(E0 + 2n) + 10n, epoch: E0 + 2n, unix: e1 + 100n, start: e1 + 50n });
    expect(await both(w, at, baker, 1, P.SOL)).toEqual({ sdk: "PotLocked", program: "PotLocked" });
  });
});
