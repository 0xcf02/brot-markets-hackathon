/**
 * Purpose: "My entries" keeps a closed USDC campaign in USDC (F1c, red team RT-3; reproduced on the local v5 stack at
 *          418c95a3, where a baker's 312.033333 USDC payout read "Received 0.312033333 SOL"). A whole USDC cycle on the
 *          binary, the bakers' joins and settlements landed through the recording RPC so their histories hold them,
 *          then the page's own reads once the campaign's account is closed: the row is USDC, its payout counted in the
 *          USDC total and never in the SOL one. And the rule that decides it (usdc-in-tx.ts): only this program's own
 *          instruction listing the campaign's token vault, never another instruction of the same transaction.
 *          Filter: `bun test tests/ -t "closed USDC campaign in my entries"`.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (USDC on devnet, 2026-11-11)
 */
import { afterEach, describe, expect, test } from "bun:test";
import { createSolanaRpc, type Address } from "@solana/kit";

import { PROGRAM_ID, Side, SYSTEM_PROGRAM_ID, vaultTokenAddress, type DecodedEvent } from "@brot/sdk/read";
import { buildJoinCampaign } from "@brot/sdk/tx";

import { readWalletHistory } from "../../app/features/my-entries/history";
import { loadMyEntries } from "../../app/features/my-entries/load";
import { myEntries } from "../../app/features/my-entries/model";
import { usdcCampaignsIn } from "../../app/features/my-entries/usdc-in-tx";
import { readCampaign } from "../brot/flows";
import { resolveNo } from "../brot/free-openings";
import { expectOk, send } from "../brot/setup";
import {
  closeIx,
  collectIx,
  openUsdc,
  prizeIx,
  settleEntryIx,
  shareIx,
  USD,
  usdcBaker,
  usdcOf,
  usdcWorld,
  type UsdcWorld,
} from "../brot/usdc-support";
import { tallyAndFinalize } from "../brot/vouchers";
import { landVia } from "./cycle";
import { startFakeChain, type FakeChain } from "./fake-chain";

let chain: FakeChain | null = null;
afterEach(() => chain?.close());

const joinIx = async (w: UsdcWorld, baker: Parameters<typeof buildJoinCampaign>[0]["baker"], c: Address, side: Side) =>
  buildJoinCampaign({
    ...{ baker, campaign: c, metricAccount: readCampaign(w, c).metric_account as Address, side },
    ...{ amount: 20n * USD, minReturnBps: 0, expectedEntryTotal: 0n, joinIndex: 0, maxTurboLamports: 0n },
    usdc: w.usdc,
  });

describe("closed USDC campaign in my entries", () => {
  test("a winner's row stays USDC after the close, its payout in the USDC total only", async () => {
    const w = await usdcWorld();
    chain = startFakeChain(w);
    const rpc = createSolanaRpc(chain.url);
    const opened = await openUsdc(w);
    expectOk(opened.sent);
    const { campaign } = opened;
    const [winner, loser] = [w.baker, await usdcBaker(w)];
    await landVia(chain, winner, [await joinIx(w, winner, campaign, Side.No)]);
    await landVia(chain, loser, [await joinIx(w, loser, campaign, Side.Yes)]);
    await resolveNo(w, campaign);
    await tallyAndFinalize(w, campaign, [winner.address, loser.address]);
    const before = await usdcOf(w, winner.address);
    for (const baker of [winner, loser]) await landVia(chain, baker, [await settleEntryIx(w, campaign, baker.address)]);
    const paid = (await usdcOf(w, winner.address)) - before;
    expect(paid > 20n * USD).toBe(true);
    for (const ix of [
      await shareIx(w, campaign, w.creator.address),
      await collectIx(w, campaign),
      await prizeIx(w, campaign, w.creator.address),
      await closeIx(w, campaign, w.creator.address),
    ])
      expectOk(await send(w, [ix]));

    const history = await readWalletHistory(rpc, winner.address);
    expect(history.usdc).toEqual([campaign]);
    // As the page asks: the campaigns the history names (the read API lists none once it is closed).
    const data = await loadMyEntries(rpc, winner.address, [campaign]);
    const summary = myEntries(winner.address, data, history.events, new Map(), history.usdc);
    const row = summary.rows.find((r) => r.campaign === campaign)!;
    expect(row).toMatchObject({ state: "closedAccount", money: "USDC", payout: { kind: "received", amount: paid } });
    expect(row.sides).toMatchObject({ no: 20n * USD });
    expect(summary.usdc.received).toBe(paid);
    expect(summary.received).toBe(0n);
    // Without what the history says (the defect), the same row reads SOL.
    expect(myEntries(winner.address, data, history.events).rows[0].money).toBe("SOL");
  });
});

describe("closed USDC campaign in my entries: the rule", () => {
  const event = (campaign: string, ixIndex: number) =>
    ({
      name: "EntrySettled",
      data: { campaign },
      key: { signature: "s", ixIndex, innerIndex: 0 },
    }) as unknown as DecodedEvent;
  const tx = (instructions: { programIdIndex: number; accounts: number[] }[], keys: string[]) =>
    ({
      slot: 1,
      transaction: { signatures: ["s"], message: { accountKeys: keys, instructions } },
      meta: { err: null },
    }) as never;

  test("only this program's own instruction listing the token vault makes a campaign USDC", async () => {
    const campaign = "6RQ6BrByCa3YXTYHg4hGZx2tKNAGZUjUd7pPfBHfoEqt";
    const vault = await vaultTokenAddress(campaign as Address);
    const keys = [PROGRAM_ID, campaign, vault, SYSTEM_PROGRAM_ID];
    // The program's instruction lists it: USDC.
    expect(await usdcCampaignsIn(tx([{ programIdIndex: 0, accounts: [1, 2] }], keys), [event(campaign, 0)])).toEqual([
      campaign,
    ]);
    // Another instruction of the transaction lists it, the program's does not: nothing is proved.
    const elsewhere = tx(
      [
        { programIdIndex: 0, accounts: [1] },
        { programIdIndex: 3, accounts: [2] },
      ],
      keys,
    );
    expect(await usdcCampaignsIn(elsewhere, [event(campaign, 0)])).toEqual([]);
    // The event's instruction is another program's (this program under a call): not classified.
    expect(await usdcCampaignsIn(tx([{ programIdIndex: 3, accounts: [1, 2] }], keys), [event(campaign, 0)])).toEqual(
      [],
    );
    // No instruction at the event's index: nothing.
    expect(await usdcCampaignsIn(tx([], keys), [event(campaign, 0)])).toEqual([]);
  });

  test("M-1: a permissionless instruction that lists the vault beside the wallet's own proves nothing", async () => {
    // A SOL campaign's finalize_campaign ignores extra accounts, so a third party can append the vault to it and put
    // the victim's settle_entry (no signature needed) in the same transaction. Only the wallet's own event counts.
    const campaign = "6RQ6BrByCa3YXTYHg4hGZx2tKNAGZUjUd7pPfBHfoEqt";
    const vault = await vaultTokenAddress(campaign as Address);
    const keys = [PROGRAM_ID, campaign, vault, SYSTEM_PROGRAM_ID];
    const spoof = tx(
      [
        { programIdIndex: 0, accounts: [1, 2] }, // finalize_campaign with the vault appended
        { programIdIndex: 0, accounts: [1] }, // settle_entry of the victim, no vault: a SOL payout
      ],
      keys,
    );
    const finalized = { ...event(campaign, 0), name: "CampaignFinalized" } as DecodedEvent;
    const settled = event(campaign, 1);
    // What the history now classifies: the wallet's own event alone.
    expect(await usdcCampaignsIn(spoof, [settled])).toEqual([]);
    // What it classified before the fix: every event of the transaction, so the spoof worked.
    expect(await usdcCampaignsIn(spoof, [finalized, settled])).toEqual([campaign]);
  });
});
