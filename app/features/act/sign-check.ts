/**
 * Purpose: what a site act's sheet decides at the moment of signing, without React (Sprint 34, the review round): the
 *          prepared bytes are still the program's deploy this bundle was built for (A-8 again, at sign) and their
 *          blockhash still has room to land, else the act is prepared again; after the wallet answers with an error,
 *          whether nothing was sent (a refusal in the wallet, a preflight that refused to send, A-8's pause: the entry
 *          flow's own rule, failures.ts) or it may have been, and the page reads the chain again; and the key that
 *          resets a sheet whenever the act's inputs change, so "Sign" never sends an act prepared for other inputs.
 * Version: 0.1.0
 * Sprint:  34 (the site for v5)
 */
import { ProgramUpgraded, assertDeploy, type SolanaRpc } from "@brot/sdk/read";

import { fromError, nothingSent } from "../entry/failures";
import { ACT } from "./copy";
import { NoDeployKnown, type PreparedAct } from "./site-act";

/** Blocks short of the blockhash's last valid height at which a prepared act is prepared again before signing. */
export const SIGN_MARGIN_BLOCKS = 20n;

/**
 * "ok" while the prepared act may still land as prepared; "stale" when its blockhash is about to expire. Throws
 * `ProgramUpgraded` (or `NoDeployKnown`) when the program is no longer the deploy this bundle was built for.
 */
export async function checkBeforeSign(
  rpc: SolanaRpc,
  ready: Pick<PreparedAct, "deploySlot" | "lastValidBlockHeight">,
): Promise<"ok" | "stale"> {
  if (ready.deploySlot === null) throw new NoDeployKnown("this build of the site names no program deploy: it never signs");
  if (ready.deploySlot !== undefined) await assertDeploy(rpc, ready.deploySlot);
  if (ready.lastValidBlockHeight === null) return "stale";
  const height = await rpc.getBlockHeight({ commitment: "confirmed" }).send();
  return height + SIGN_MARGIN_BLOCKS >= ready.lastValidBlockHeight ? "stale" : "ok";
}

/** Why nothing was built or signed, in words. */
export const whyOf = (error: unknown): string =>
  error instanceof NoDeployKnown
    ? ACT.noDeploy
    : error instanceof ProgramUpgraded
      ? ACT.upgraded
      : error instanceof Error
        ? error.message
        : "the cluster did not answer";

/** The wallet's error after the hand-off: proven not sent, or maybe sent (a timeout, a lost confirmation). */
export function afterSendError(error: unknown): { sent: "no" | "maybe"; why: string } {
  return { sent: nothingSent(fromError(error)) ? "no" : "maybe", why: whyOf(error) };
}

/** A key of the act's inputs: the sheet starts over whenever it changes (bigints written as decimals). */
export const actKey = (...parts: readonly unknown[]): string =>
  JSON.stringify(parts, (_, v) => (typeof v === "bigint" ? v.toString() : v));
