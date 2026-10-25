/**
 * Purpose: keeper v5's settlement steps (Sprint 31), pure and with fake builders: a finalized campaign's open prizes
 *          each get a `settle_sponsor_prize` to the stored sponsor (none before finalize, none settled, none of another
 *          campaign), and the close waits for `sponsors_open` = 0; an expired voucher gets a `voucher_reclaim` to its
 *          stored loader, strictly after its expiry; each step is off (no instruction) while its builder is absent and
 *          built by the injected one otherwise; `settle_entry` uses an injected fee-vault builder once there; the steps
 *          off are named; the start refuses an RPC of another cluster than KEEPER_CLUSTER says.
 * Version: 0.0.1
 * Sprint:  31 (keeper v5)
 */
import { describe, expect, test } from "bun:test";
import type { Instruction } from "@solana/kit";
import { Status, type SolanaRpc } from "@brot/sdk/read";

import type { PrizeSponsorAt, VoucherAt } from "../src/accounts-v5";
import { checkCluster, GENESIS } from "../src/cluster-check";
import { buildStep } from "../src/settle";
import { closable } from "../src/settle-plan";
import { reclaimSteps, sponsorPrizeSteps } from "../src/settle-plan-v5";
import { SDK_V5_BUILDERS, stepsOff, type V5Builders } from "../src/v5-builders";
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
    expect(await buildStep(sponsorStep, SDK_V5_BUILDERS)).toBeNull();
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
    expect(stepsOff(SDK_V5_BUILDERS)).toEqual([
      "settle_sponsor_prize",
      "voucher_reclaim",
      "settle_entry's fee-vault account",
      "house_open_campaign",
    ]);
    expect(stepsOff(b)).toEqual(["house_open_campaign"]);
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
