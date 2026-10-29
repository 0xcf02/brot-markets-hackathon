/**
 * Purpose: keeper v5's settlement steps (Sprint 31), pure and with fake builders: a finalized campaign's open prizes
 *          each get a `settle_sponsor_prize` to the stored sponsor (none before finalize, none settled, none of another
 *          campaign), and the close waits for `sponsors_open` = 0; an expired voucher gets a `voucher_reclaim` to its
 *          stored loader, strictly after its expiry; each step is off (no instruction) while its builder is absent and
 *          built by the injected one otherwise; `settle_entry` uses an injected fee-vault builder once there; the steps
 *          off are named; the start refuses an RPC of another cluster than KEEPER_CLUSTER says. Since Sprint 33 the SDK's
 *          four builders are wired (none off), each step built exactly as the SDK builds it (the reclaim and
 *          `settle_entry` with the fee vault), and the house opening's adapter passes the config's question grid and
 *          leaves the opener's slot to the keeper's own key, the message's one signer.
 * Version: 0.1.0 (Sprint 33: the SDK's builders wired)
 * Sprint:  31 (keeper v5); 33
 */
import { describe, expect, test } from "bun:test";
import {
  AccountRole,
  createNoopSigner,
  generateKeyPairSigner,
  signTransactionMessageWithSigners,
  type Blockhash,
  type Instruction,
} from "@solana/kit";
import { configAddress, feeVaultAddress, ReaderKind, Status, type SolanaRpc } from "@brot/sdk/read";
import { buildHouseOpenCampaign, buildSettleSponsorPrize, buildVoucherReclaim } from "@brot/sdk/tx";

import type { PrizeSponsorAt, VoucherAt } from "../src/accounts-v5";
import { checkCluster, GENESIS } from "../src/cluster-check";
import { messageWith } from "../src/send";
import { buildStep } from "../src/settle";
import { closable } from "../src/settle-plan";
import { reclaimSteps, sponsorPrizeSteps } from "../src/settle-plan-v5";
import { SDK_V5_BUILDERS, stepsOff, type HouseOpening, type V5Builders } from "../src/v5-builders";
import { at, KEY } from "./kit/accounts";

const NOW = 1_800_000_000n;
const prize = (campaign: number, sponsor: number, settled = false): PrizeSponsorAt =>
  ({
    address: KEY(20 + sponsor),
    prize: { campaign: KEY(campaign), sponsor: KEY(sponsor), settled },
  }) as unknown as PrizeSponsorAt;
const voucher = (n: number, expiresAt: bigint): VoucherAt =>
  ({ address: KEY(n), voucher: { expiresAt, loadedBy: KEY(9), baker: KEY(8) } }) as unknown as VoucherAt;
const fake = (name: string) => async () =>
  ({ programAddress: KEY(0), data: new TextEncoder().encode(name) }) as unknown as Instruction;

describe("keeper v5's steps", () => {
  test("the open prizes of a finalized campaign, to their stored sponsors; the close waits for them", () => {
    const settling = at(1, { status: Status.Settling, sponsorsOpen: 2 });
    const prizes = [prize(1, 3), prize(1, 4, true), prize(2, 5)];
    expect(sponsorPrizeSteps(settling, prizes)).toEqual([{ kind: "sponsorPrize", campaign: KEY(1), sponsor: KEY(3) }]);
    expect(sponsorPrizeSteps(at(1, { status: Status.InReview, sponsorsOpen: 2 }), prizes)).toEqual([]);
    const done = { status: Status.Settled, feeCollected: true, prizeSettled: true, creatorShareSettled: true };
    expect(closable(at(1, { ...done, sponsorsOpen: 1 }).campaign)).toBe(false);
    expect(closable(at(1, { ...done, sponsorsOpen: 0 }).campaign)).toBe(true);
  });

  test("an expired voucher back to its stored loader, strictly after its expiry", () => {
    expect(reclaimSteps([voucher(1, NOW - 1n), voucher(2, NOW), voucher(3, NOW + 1n)], NOW)).toEqual([
      { kind: "voucherReclaim", voucher: KEY(1), loader: KEY(9) },
    ]);
  });

  test("each step off without its builder, built by the injected one with it; settle_entry's builder injected", async () => {
    const sponsorStep = { kind: "sponsorPrize", campaign: KEY(1), sponsor: KEY(3) } as const;
    const reclaimStep = { kind: "voucherReclaim", voucher: KEY(1), loader: KEY(9) } as const;
    expect(await buildStep(sponsorStep, {})).toBeNull();
    expect(await buildStep(reclaimStep)).toBeNull();
    const b: V5Builders = {
      settleSponsorPrize: fake("prize"),
      voucherReclaim: fake("reclaim"),
      settleEntry: fake("entry"),
    };
    const decoded = async (step: Parameters<typeof buildStep>[0]) =>
      new TextDecoder().decode((await buildStep(step, b))!.ix.data as Uint8Array);
    expect(await decoded(sponsorStep)).toBe("prize");
    expect(await decoded(reclaimStep)).toBe("reclaim");
    expect(await decoded({ kind: "settleEntry", campaign: KEY(1), baker: KEY(2) })).toBe("entry");
    expect((await buildStep(sponsorStep, b))!.key).toBe(`sponsorPrize:${KEY(1)}:${KEY(3)}`);
    expect(stepsOff({})).toEqual([
      "settle_sponsor_prize",
      "voucher_reclaim",
      "settle_entry's fee-vault account",
      "house_open_campaign",
    ]);
    expect(stepsOff(b)).toEqual(["house_open_campaign"]);
  });

  test("Sprint 33: the SDK's four builders are wired, each step built as the SDK builds it", async () => {
    expect(stepsOff(SDK_V5_BUILDERS)).toEqual([]);
    const ixOf = async (step: Parameters<typeof buildStep>[0]) => (await buildStep(step, SDK_V5_BUILDERS))!.ix;
    expect(await ixOf({ kind: "sponsorPrize", campaign: KEY(1), sponsor: KEY(3) })).toEqual(
      await buildSettleSponsorPrize({ campaign: KEY(1), sponsor: KEY(3) }),
    );
    const reclaim = await ixOf({ kind: "voucherReclaim", voucher: KEY(1), loader: KEY(9) });
    expect(reclaim).toEqual(await buildVoucherReclaim({ voucher: KEY(1), loader: KEY(9) }));
    const addresses = (ix: Instruction) => ix.accounts!.map((a) => a.address as string);
    expect(addresses(reclaim)).toEqual(expect.arrayContaining([await configAddress(), await feeVaultAddress()]));
    const entry = await ixOf({ kind: "settleEntry", campaign: KEY(1), baker: KEY(2) });
    expect(addresses(entry)).toContain(await feeVaultAddress());
  });

  test("the house opening's adapter: the SDK's instruction, the opener a plain slot the keeper's key signs", async () => {
    const opener = await generateKeyPairSigner();
    const opening: HouseOpening = {
      ...{ opener: opener.address, id: 77n, kind: ReaderKind.PriceTouch, direction: 0, feedId: new Uint8Array(32) },
      ...{ metricAccount: KEY(9), target: 15_000_000_000n, deadlineAt: NOW + 86_850n, epoch: 0n },
      ...{ expectedParamsVersion: 7, questionGridSecs: 600 },
    };
    const ix = await SDK_V5_BUILDERS.houseOpenCampaign!(opening);
    const sdk = await buildHouseOpenCampaign({
      opener: createNoopSigner(opener.address),
      args: { ...opening, kind: ReaderKind.PriceTouch },
      metricAccount: KEY(9),
      questionGridSecs: 600,
    });
    expect(ix.data).toEqual(sdk.data);
    expect(ix.accounts).toEqual(sdk.accounts!.map(({ address, role }) => ({ address, role })));
    expect(ix.accounts![0]).toEqual({ address: opener.address, role: AccountRole.WRITABLE_SIGNER });
    // The grid moves the question marker: a builder without the config's grid would name another account.
    const grid300 = await SDK_V5_BUILDERS.houseOpenCampaign!({ ...opening, questionGridSecs: 300 });
    expect(grid300.accounts).not.toEqual(ix.accounts);
    // The keeper's key pair, the opener and the fee payer, signs the message alone: no second signer for its address.
    const lifetime = { blockhash: "11111111111111111111111111111111" as Blockhash, lastValidBlockHeight: 1n };
    const signed = await signTransactionMessageWithSigners(messageWith(opener, [ix], lifetime));
    expect(Object.keys(signed.signatures)).toEqual([opener.address]);
  });

  test("the start refuses an RPC of another cluster than KEEPER_CLUSTER says", async () => {
    const rpcOf = (genesis: string) =>
      ({ getGenesisHash: () => ({ send: async () => genesis }) }) as unknown as SolanaRpc;
    expect(await checkCluster(rpcOf(GENESIS.mainnet), "mainnet")).toBe(GENESIS.mainnet);
    await expect(checkCluster(rpcOf(GENESIS.devnet), "mainnet")).rejects.toThrow("KEEPER_CLUSTER is mainnet");
    await expect(checkCluster(rpcOf(GENESIS.mainnet), "devnet")).rejects.toThrow("another cluster");
    await expect(checkCluster(rpcOf(GENESIS.devnet), "local")).rejects.toThrow("the RPC is devnet");
    expect(await checkCluster(rpcOf("LocalGenesis1111111111111111111111111111111"), "local")).toBe(
      "LocalGenesis1111111111111111111111111111111",
    );
  });
});
