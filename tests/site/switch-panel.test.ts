/**
 * Purpose: the team panel's switches page goes through the command's guards (app/features/admin/switches/switch-panel.ts;
 *          Sprint 37 lane s37c's fix round, red team 2): no change is blocked; FORNADA, CO_CREATOR and the gated kinds
 *          cannot be turned on; USDC on mainnet needs Circle's mint; the proposal is built only if the config read again
 *          right before still holds the masks the page showed, and it carries exactly the planner's masks.
 *          Filter: `bun test tests/ -t "panel's switches"`.
 * Version: 0.1.0
 * Sprint:  37 (V1 switch-on), lane s37c
 */
import { describe, expect, test } from "bun:test";
import { createNoopSigner } from "@solana/kit";
import { FEATURES, USDC_MAINNET_MINT, type GlobalConfig } from "@brot/sdk/read";

import { buildPanelFlip, panelPlan } from "../../app/features/admin/switches/switch-panel";

const ADMIN = "8dCZPE6AkzS3k6eWnJh8MgGrDCbsYBqXukvXKPejqzmm";
const DEVNET_MINT = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
const MVP = { featuresEnabled: 63, kindsEnabled: 14 };
const config = (switches = MVP, usdcMint = DEVNET_MINT) => ({ switches, usdcMint }) as unknown as GlobalConfig;

describe("the panel's switches", () => {
  test("blocked with no change, FORNADA, CO_CREATOR, the gated kinds, and a foreign mint on mainnet", () => {
    const problem = (wanted: typeof MVP, mainnet = false, c = config()) => panelPlan(c, wanted, mainnet).problem;
    expect(problem(MVP)).toBe("Change a switch first");
    expect(problem({ ...MVP, featuresEnabled: 63 + FEATURES.fornada })).toContain("FORNADA is blocked");
    expect(problem({ ...MVP, featuresEnabled: 63 + FEATURES.coCreator })).toContain("co-creator judge");
    expect(problem({ ...MVP, kindsEnabled: 14 + 1 })).toContain("gate D4");
    expect(problem({ ...MVP, kindsEnabled: 14 + 16 })).toContain("devnet YES");
    expect(problem({ ...MVP, kindsEnabled: 14 + 32 })).toContain("Q7");
    const usdcOn = { ...MVP, featuresEnabled: 63 + FEATURES.usdc };
    expect(problem(usdcOn)).toBeNull();
    expect(problem(usdcOn, true)).toContain("Circle's USDC");
    expect(problem(usdcOn, true, config(MVP, USDC_MAINNET_MINT))).toBeNull();
    expect(problem({ ...MVP, featuresEnabled: 63 - FEATURES.turbo })).toBeNull();
  });

  test("built only on the masks the page showed, with the planner's masks", async () => {
    const admin = createNoopSigner(ADMIN as never);
    const wanted = { ...MVP, featuresEnabled: 63 - FEATURES.turbo };
    const changed = config({ ...MVP, kindsEnabled: 15 });
    await expect(
      buildPanelFlip({ admin, seen: MVP, wanted, mainnet: false, read: async () => changed }),
    ).rejects.toThrow("changed since this page read them");
    const ix = await buildPanelFlip({ admin, seen: MVP, wanted, mainnet: false, read: async () => config() });
    const data = ix.data!;
    expect(data[0]).toBe(31);
    const view = new DataView(data.buffer, data.byteOffset);
    expect([view.getUint32(1, true), view.getUint32(5, true)]).toEqual([14, 63 - FEATURES.turbo]);
    expect(String(ix.accounts?.[0]?.address)).toBe(ADMIN);
  });
});
