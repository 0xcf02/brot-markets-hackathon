/**
 * Purpose: the team panel's switches page through the command's guards (Sprint 37 lane s37c's fix round, red team 2),
 *          without React: the page's toggles become a request by name (switch-plan.ts `requestBetween`) and the one
 *          planner checks it, so the panel refuses what scripts/deploy/switch-flip.ts refuses with no gate flag: FORNADA
 *          on, CO_CREATOR and the gated kinds (PriceTouch before D4, StakeAtLeast, DbcGraduated), USDC with no mint or,
 *          on mainnet, another mint than Circle's. Right before building, the config is read again: a change since the
 *          page read it stops the act, so no proposal is built on stale masks.
 * Version: 0.1.0
 * Sprint:  37 (V1 switch-on), lane s37c
 */
import type { GlobalConfig } from "@brot/sdk/read";
import { buildSetSwitches, type SwitchesArgs } from "@brot/sdk/tx";
import type { Instruction, TransactionSigner } from "@solana/kit";

import { NO_GATES, planFlip, requestBetween, type FlipPlan } from "./switch-plan";

const same = (a: SwitchesArgs, b: SwitchesArgs) =>
  a.featuresEnabled === b.featuresEnabled && a.kindsEnabled === b.kindsEnabled;

/** The plan of the page's wanted masks against `config`, or why the act is blocked. */
export function panelPlan(
  config: GlobalConfig,
  wanted: SwitchesArgs,
  mainnet: boolean,
): { plan: FlipPlan; problem: null } | { plan: null; problem: string } {
  if (same(config.switches, wanted)) return { plan: null, problem: "Change a switch first" };
  try {
    const request = requestBetween(config.switches, wanted);
    return {
      plan: planFlip(config.switches, request, NO_GATES, { usdcMint: config.usdcMint, mainnet }),
      problem: null,
    };
  } catch (e) {
    return { plan: null, problem: e instanceof Error ? e.message : String(e) };
  }
}

/** `admin_set_switches` for `wanted`, built only if the config read again still holds the masks the page showed. */
export async function buildPanelFlip(a: {
  admin: TransactionSigner;
  seen: SwitchesArgs;
  wanted: SwitchesArgs;
  mainnet: boolean;
  read: () => Promise<GlobalConfig>;
}): Promise<Instruction> {
  const fresh = await a.read();
  if (!same(fresh.switches, a.seen))
    throw new Error("The switches changed since this page read them: reload the page and plan again");
  const planned = panelPlan(fresh, a.wanted, a.mainnet);
  if (planned.plan === null) throw new Error(planned.problem);
  return buildSetSwitches({ admin: a.admin, switches: planned.plan.after });
}
