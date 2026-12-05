/**
 * Purpose: `ready(prepared)` for the SDK tests: the prepared transaction when `prepareJoin` or
 *          `prepareOpenCampaign` says ready, or a failure that names the stage that stopped it (the SDK's
 *          checks, with the program's error, or the simulation, with the cluster's; Sprint 47: a kind 19 opening's
 *          `timing`, with its retry line).
 * Version: 0.1.1
 * Sprint:  05 (SDK); 47
 */
import type { PreparedCakeOpening, PreparedJoin, PreparedOpening } from "@brot/sdk/tx";

export function ready<T extends PreparedJoin | PreparedOpening | PreparedCakeOpening>(
  prepared: T,
): Extract<T, { ok: true }> {
  if (prepared.ok) return prepared as Extract<T, { ok: true }>;
  const why =
    prepared.stage === "timing"
      ? prepared.retry
      : prepared.stage === "check"
        ? prepared.check.refusal.errorName
        : prepared.stage === "funds"
          ? prepared.funds.problem
          : (prepared.simulation.errorName ?? String(prepared.simulation.err));
  throw new Error(`not ready, stopped at the ${prepared.stage}: ${why}`);
}
