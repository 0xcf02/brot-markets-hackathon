/**
 * Purpose: A-3 for an added prize (Sprint 26; V5-PROGRAM-SPEC 1.0.5 section 5.5), end to end against the program's
 *          state (LiteSVM behind a local RPC endpoint): re-read, checked, quoted, built, summarised from the bytes the
 *          wallet signs and simulated by `prepareSponsorPrize`, then signed and landed; a retry once the first landed
 *          is refused (`SponsorAlreadyAdded`, A-9); a refusal stops at the check in the program's order (the judge, the
 *          pause, the range, the creator's minimum); creation rules that changed after the preparation refuse the
 *          signed prize, and a retry with the saved version stops at the check.
 *          Filter: `bun test tests/ -t "an added prize is prepared"`.
 * Version: 0.0.1
 * Sprint:  26 (sponsorship by added prizes). Needs the SBF build.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { isFailedTransaction } from "@solana/kit-plugin-litesvm";
import { createSolanaRpc, signTransactionMessageWithSigners, type Instruction } from "@solana/kit";

import { prepareSponsorPrize, type PreparedSponsorPrize } from "@brot/sdk/tx";

import { DEFAULT_PARAMS, readCampaign, SOL_PRICE } from "../brot/flows";
import * as I from "../brot/instructions";
import * as P from "../brot/program";
import { prizeCost, prizeParts, prizeRent, prizeWorld, readPrize } from "../brot/prizes";
import { expectError, expectOk, now, send, setPriceAccount } from "../brot/setup";
import { opened } from "../brot/vouchers";
import { startFakeRpc, type FakeRpc } from "./fake-rpc";

let rpc: FakeRpc | null = null;
afterEach(() => rpc?.close());

function ready(prepared: PreparedSponsorPrize): Extract<PreparedSponsorPrize, { ok: true }> {
  if (prepared.ok) return prepared;
  const why =
    prepared.stage === "check"
      ? prepared.check.refusal.errorName
      : prepared.stage === "funds" // a USDC campaign's only (prize-prepare-usdc.test.ts)
        ? prepared.funds.problem
        : (prepared.simulation.errorName ?? String(prepared.simulation.err));
  throw new Error(`not ready, stopped at the ${prepared.stage}: ${why}`);
}
const refusal = (prepared: PreparedSponsorPrize) =>
  prepared.ok || prepared.stage !== "check" ? null : prepared.check.refusal.errorName;

async function preparing() {
  const w = await prizeWorld();
  const { campaign } = await opened(w);
  rpc = startFakeRpc(w);
  const client = createSolanaRpc(rpc.url);
  const prepare = (more: Partial<Parameters<typeof prepareSponsorPrize>[0]> = {}) =>
    prepareSponsorPrize({ rpc: client, sponsor: w.sponsor, campaign, usd: 500n, ...more });
  return { w, campaign, prepare };
}

describe("an added prize is prepared, then signed", () => {
  test("the quote, max_lamports, the whole debit, the signed bytes, then what landed", async () => {
    const { w, campaign, prepare } = await preparing();
    const prepared = ready(await prepare());
    const parts = prizeParts(w, campaign, 500n);
    const paid = prizeCost(w, 500n);
    expect(prepared.check).toMatchObject({ isCreator: false, charge: { paid, pot: parts.pot, brot: parts.brot } });
    expect(prepared.maxLamports).toBe(paid + (paid * 100n + 9_999n) / 10_000n);
    expect(prepared.expectedParamsVersion).toBe(0);
    expect(prepared.debit).toEqual({
      payment: paid,
      maxPayment: prepared.maxLamports,
      rent: prizeRent(w),
      networkFee: 5_000n,
      total: paid + prizeRent(w) + 5_000n,
      maxTotal: prepared.maxLamports + prizeRent(w) + 5_000n,
    });
    expect(prepared.simulation.events.map((e) => e.name)).toEqual(["SponsorPrizeAdded"]);
    const { summary } = prepared;
    expect([summary.trusted, summary.feePayer]).toEqual([true, w.sponsor.address]);
    for (const words of ["Crypto.BTC/USD", "US$500", "85.00% of it the pot part and 15.00% Brot's part"]) {
      expect(summary.lines[1]).toContain(words);
    }
    const signed = await signTransactionMessageWithSigners(prepared.message);
    expect(signed.messageBytes).toEqual(prepared.transaction.messageBytes);
    expect(isFailedTransaction(w.client.svm.sendTransaction(signed))).toBe(false);
    expect(readCampaign(w, campaign)).toMatchObject({ sponsor_prize_lamports: parts.pot, sponsors_open: 1 });
    expect(await readPrize(w, campaign, w.sponsor.address)).toMatchObject({ usd: 500n, brot_lamports: parts.brot });
    // A-9: the retry of a prize that landed is refused at the check, never charged twice.
    expect(refusal(await prepare({ maxLamports: prepared.maxLamports }))).toBe("SponsorAlreadyAdded");
  });

  test("a refusal stops at the check, in the program's order", async () => {
    const { w, campaign, prepare } = await preparing();
    expect(refusal(await prepare({ sponsor: w.admin }))).toBe("JudgeAddsNoPrize");
    expect(refusal(await prepare({ usd: 5_001n }))).toBe("SponsorAmountOutOfRange");
    // The creator's own prize: below the campaign's minimum entry once SOL is dearer (the minimum was set at opening).
    setPriceAccount(w.client, P.SOL_USD_ACCOUNT, "pyth-sol-usd-devnet", {
      price: SOL_PRICE * 2n,
      conf: 0n,
      publishTime: now(w.client) - 5n,
    });
    expect(refusal(await prepare({ sponsor: w.creator, usd: 1n }))).toBe("SponsorAmountOutOfRange");
    expect(ready(await prepare({ sponsor: w.creator, usd: 3n })).check.isCreator).toBe(true);
    expectOk(await send(w, [await I.pauseEntriesIx(w.team)]));
    // The judge first, then the pause, before the range (sponsor_add_prize.rs).
    expect(refusal(await prepare({ sponsor: w.team }))).toBe("JudgeAddsNoPrize");
    expect(refusal(await prepare({ usd: 1n }))).toBe("JoinWhilePaused");
    expect(readCampaign(w, campaign).sponsors_open).toBe(0);
  });

  test("creation rules changed after the preparation: the signed prize is refused, a saved retry stops", async () => {
    const { w, campaign, prepare } = await preparing();
    const prepared = ready(await prepare());
    expectOk(await send(w, [await I.setCreationParamsIx(w.admin, { ...DEFAULT_PARAMS, max_price_age: 59 })]));
    expectError(await send(w, [prepared.message.instructions[0] as Instruction]), "CreationParamsChanged");
    expect(await readPrize(w, campaign, w.sponsor.address)).toBeNull();
    const saved = { expectedParamsVersion: prepared.expectedParamsVersion, maxLamports: prepared.maxLamports };
    expect(refusal(await prepare(saved))).toBe("CreationParamsChanged");
    expect(ready(await prepare({ ...saved, expectedParamsVersion: 1 })).expectedParamsVersion).toBe(1);
  });
});
