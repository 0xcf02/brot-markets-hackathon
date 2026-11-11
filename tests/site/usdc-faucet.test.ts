/**
 * Purpose: the "Get devnet USDC" link (2026-11-11, USDC on devnet): Circle's faucet only in a build that names devnet
 *          itself (no default stands in, the review's L-2), only on a campaign in Circle's devnet USDC, and only for a
 *          wallet with no USDC account or less than its entry and Turbo; never in a build for another cluster or with
 *          the cluster unset, never before the account is read, never for a wallet that can pay.
 *          Filter: `bun test tests/ -t "devnet USDC faucet"`.
 * Version: 0.2.0 (the review's L-2; 0.1.0)
 * Sprint:  outside the roadmap (USDC on devnet, 2026-11-11)
 */
import { describe, expect, test } from "bun:test";

import { USDC_DEVNET_MINT, USDC_FAUCET_URL, usdcFaucetUrl } from "../../app/features/usdc/faucet";

const at = (over: Partial<Parameters<typeof usdcFaucetUrl>[0]>) =>
  usdcFaucetUrl({
    cluster: "devnet",
    mint: USDC_DEVNET_MINT,
    accountRead: true,
    units: null,
    entry: 10_000_000n,
    ...over,
  });

describe("devnet USDC faucet", () => {
  test("offered on devnet to a wallet with no USDC account, or less than its entry and Turbo", () => {
    expect(at({})).toBe(USDC_FAUCET_URL);
    expect(at({ units: 9_999_999n })).toBe(USDC_FAUCET_URL);
    expect(at({ units: 10_000_000n, entry: 10_500_000n })).toBe(USDC_FAUCET_URL); // 10 USDC + 5% Turbo
    expect(USDC_FAUCET_URL).toBe("https://faucet.circle.com/");
    expect(USDC_DEVNET_MINT).toBe("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");
  });

  test("never in a mainnet build, an unset cluster, another mint, before the read, or to a wallet that can pay", () => {
    expect(at({ cluster: "mainnet-beta" })).toBeNull();
    expect(at({ cluster: undefined })).toBeNull();
    expect(at({ mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" })).toBeNull();
    expect(at({ mint: null })).toBeNull();
    expect(at({ accountRead: false })).toBeNull();
    expect(at({ units: 10_000_000n })).toBeNull();
    expect(at({ units: 5n, entry: null })).toBeNull();
  });
});
