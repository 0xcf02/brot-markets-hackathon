/**
 * Purpose: a voucher entry in "My entries" (Sprint 34's review, findings 3 and I3): the join a voucher paid
 *          (`VoucherUsed`) is in the wallet's history read the way the page reads it, after the settlement closed the
 *          Entry; what went in shows the voucher's part apart (it was the loader's, never the baker's), and a void
 *          refunds the baker nothing of it: `EntrySettled` sends the principal to the fee vault (spec §5.8), so the
 *          page shows no loss the baker did not pay. Run on the binary in LiteSVM behind the recording RPC.
 *          Filter: `bun test tests/ -t "a voucher entry in My entries"`.
 * Version: 0.1.0
 * Sprint:  34 (the review's fix round)
 */
import { afterEach, describe, expect, test } from "bun:test";
import { createSolanaRpc } from "@solana/kit";
import { entryAddress } from "@brot/sdk/read";
import { buildSettleEntry } from "@brot/sdk/tx";

import { namesWallet, readWalletHistory } from "../../app/features/my-entries/history";
import { putBy, receivedBy } from "../../app/features/my-entries/received";
import * as P from "../brot/program";
import { expectOk, fundedWallet, send } from "../brot/setup";
import { load, opened, resolveVoid, spendIx, tallyAndFinalize, validityIx, voucherWorld } from "../brot/vouchers";
import { landVia } from "./cycle";
import { startFakeChain, type FakeChain } from "./fake-chain";

let chain: FakeChain | null = null;
afterEach(() => chain?.close());

describe("a voucher entry in My entries", () => {
  test("the voucher's join is read back after the Entry closes, its part kept apart and never paid to the baker", async () => {
    const w = await voucherWorld();
    const { campaign } = await opened(w);
    expectOk(await send(w, [await validityIx(w.admin, 86_400)]));
    expectOk(await load(w, w.voucherAuthority, w.baker.address, P.SOL));
    chain = startFakeChain(w);
    await landVia(chain, w.baker, [await spendIx(w, w.baker, campaign, { side: P.Side.No })]);

    // A stale-feed void refunds every entry whole: the baker's own part to the baker, the voucher's to the fee vault.
    await resolveVoid(w, campaign);
    await tallyAndFinalize(w, campaign, [w.baker.address]);
    const keeper = await fundedWallet(w);
    await landVia(chain, keeper, [await buildSettleEntry({ campaign, baker: w.baker.address })]);
    expect(w.client.svm.getAccount(await entryAddress(campaign, w.baker.address)).exists).toBe(false);

    const history = await readWalletHistory(createSolanaRpc(chain.url), w.baker.address);
    const used = history.events.find((e) => e.name === "VoucherUsed");
    expect(used && namesWallet(used, w.baker.address)).toBe(true);
    expect(putBy(w.baker.address, history.events).get(campaign)).toEqual({ yes: 0n, no: P.SOL, voucher: P.SOL });

    const settled = history.events.find((e) => e.name === "EntrySettled");
    expect(settled?.data).toMatchObject({ amount: 0n, voucherToFee: P.SOL });
    expect(receivedBy(w.baker.address, history.events).byCampaign.get(campaign)).toMatchObject({
      asBaker: 0n,
      entrySettled: true,
    });
  });

  test("a plain entry's sides carry no voucher part", () => {
    const events = [
      {
        name: "EntryAdded",
        data: { campaign: "c", baker: "ana", side: 1, amount: 5n, turboAmount: 0n },
        key: { signature: "s", ixIndex: 0, innerIndex: 0 },
        slot: 1n,
      },
    ] as never;
    expect(putBy("ana", events).get("c")).toEqual({ yes: 0n, no: 5n });
  });
});
