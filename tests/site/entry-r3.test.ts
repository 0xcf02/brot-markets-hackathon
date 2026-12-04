/**
 * Purpose: the site's two paths into an R3 campaign's join (the delta red team's D-3, Sprint 55's train fix round), prepared the way the page prepares
 *          them through the fake RPC over LiteSVM: `prepareEntry` (told the site's cluster, `SITE_CLUSTER`) and the voucher act `prepareVoucherEntry`
 *          (told the cluster and the Cake) come back ok for a wallet that is not the poster, the voucher's bytes land, the entry refuses a cluster that is not
 *          devnet's, and the act prepared as it was before the fix (no cluster, no Cake) is never ok, so nothing signs an R3 join untrusted.
 *          Needs the SBF build. Filter: `bun test tests/ -t "the site's R3 joins"`.
 * Version: 0.1.0
 * Sprint:  55 (the train fix round)
 */
import { afterEach, describe, expect, test } from "bun:test";
import { createSolanaRpc } from "@solana/kit";
import { decodeCampaign, decodeVoucher } from "@brot/sdk/read";
import { buildJoinWithVoucher } from "@brot/sdk/tx";

import { prepareSiteAct, walletTransactionOf } from "../../app/features/act/site-act";
import { prepareVoucherEntry } from "../../app/features/entry/voucher";
import { prepareEntry } from "../../app/features/entry/submit";
import * as P from "../brot/program";
import { ask, ledgerWorld, openLedger } from "../brot/questions-ledger-kit";
import { expectOk } from "../brot/setup";
import { load } from "../brot/vouchers";
import { startFakeChain, type FakeChain } from "./fake-chain";
import { rawOf, testWallet } from "./support";

let chain: FakeChain | null = null;
afterEach(() => chain?.close());

async function r3() {
  const { w } = await ledgerWorld();
  const o = await openLedger(w, ask(112, w, []));
  expectOk(o.sent);
  expectOk(await load(w, w.voucherAuthority, w.baker.address, 5n * P.SOL));
  chain = startFakeChain(w);
  const rpc = createSolanaRpc(chain.url);
  const voucher = decodeVoucher(rawOf(w, await P.voucherPda(w.baker.address, 0n)));
  return { w, rpc, campaign: o.campaign as string, voucher };
}

describe("the site's R3 joins", () => {
  test("a join prepared for the site's cluster is ok; any other cluster is refused, with the reason", async () => {
    const { w, rpc, campaign } = await r3();
    const choice = { rpc, campaign, baker: w.baker.address, side: "yes" as const, amount: P.SOL };
    const ok = await prepareEntry(choice);
    expect(ok.ok && ok.summary.trusted).toBe(true);
    await expect(prepareEntry({ ...choice, cluster: "mainnet" })).rejects.toThrow(/not prepared for mainnet/);
  });

  test("the voucher act is ok, its bytes land and spend the voucher", async () => {
    const { w, rpc, campaign, voucher } = await r3();
    const act = await prepareVoucherEntry({
      ...{ rpc, wallet: w.baker.address, campaign, voucher, side: "no" as const, turbo: false },
      ...{ deploySlot: undefined, pending: null },
    });
    if (typeof act === "string") throw new Error(act);
    expect([act.trusted, act.ok]).toEqual([true, true]);
    await testWallet(w.baker, chain!.url)(walletTransactionOf(act));
    const spent = await P.voucherPda(w.baker.address, 0n);
    expect(w.client.svm.getAccount(spent).exists).toBe(false);
  });

  test("the act prepared without the cluster and the Cake (as before the fix) is never ok", async () => {
    const { w, rpc, campaign, voucher } = await r3();
    const account = decodeCampaign(rawOf(w, campaign as never));
    const act = await prepareSiteAct({
      ...{ rpc, wallet: w.baker.address, deploySlot: undefined, campaign: { address: campaign, account } },
      build: async (signer) =>
        buildJoinWithVoucher({
          ...{ baker: signer, campaign: campaign as never, metricAccount: account.metricAccount, nonce: voucher.nonce },
          ...{
            loader: voucher.loadedBy,
            side: P.Side.No,
            minReturnBps: 0,
            expectedEntryTotal: 0n,
            joinIndex: 0,
            r3: true,
          },
        }),
    });
    expect([act.trusted, act.ok]).toEqual([false, false]);
  });
});
