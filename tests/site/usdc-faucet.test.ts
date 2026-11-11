/**
 * Purpose: the "Get devnet USDC" link (2026-11-11, USDC on devnet): Circle's faucet on devnet only, as the wallet menu's
 *          "Get devnet SOL", and only for a wallet with no USDC account or less than its entry; never in a build for
 *          another cluster, never before the account is read, never for a wallet that can pay.
 *          Filter: `bun test tests/ -t "devnet USDC faucet"`.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (USDC on devnet, 2026-11-11)
 */
import { describe, expect, test } from "bun:test";

import { USDC_FAUCET_URL, usdcFaucetUrl } from "../../app/features/usdc/faucet";

const at = (over: Partial<Parameters<typeof usdcFaucetUrl>[0]>) =>
  usdcFaucetUrl({ cluster: "devnet", accountRead: true, units: null, entry: 10_000_000n, ...over });

describe("devnet USDC faucet", () => {
  test("offered on devnet to a wallet with no USDC account, or less than its entry", () => {
    expect(at({})).toBe(USDC_FAUCET_URL);
    expect(at({ units: 9_999_999n })).toBe(USDC_FAUCET_URL);
    expect(USDC_FAUCET_URL).toBe("https://faucet.circle.com/");
  });

  test("never in a mainnet build, before the read, or to a wallet that can pay", () => {
    expect(at({ cluster: "mainnet-beta" })).toBeNull();
    expect(at({ cluster: "mainnet" })).toBeNull();
    expect(at({ accountRead: false })).toBeNull();
    expect(at({ units: 10_000_000n })).toBeNull();
    expect(at({ units: 5n, entry: null })).toBeNull();
  });
});
