/**
 * Purpose: the cluster a join's preparation is told (the delta red team's D-3, Sprint 55's train fix round): the signed-bytes summary trusts a join on an
 *          R3 campaign only where it is told the cluster is devnet (`summary-ledger.ts`, `ledgerJoinTail`: the build with `ledger-post`), so a preparation
 *          that found the campaign R3 and was not given the cluster refuses before it builds anything, with that reason; it never takes the cluster
 *          from the campaign alone. Any other join passes the cluster on when it has one and is otherwise as it was.
 * Version: 0.1.0
 * Sprint:  55 (train fix round)
 */
import type { Cluster } from "../read/clusters";

/** Throws, with the reason, unless an R3 campaign's join is prepared for devnet; a join that is not R3 is never refused here. */
export function requireR3Cluster(r3: boolean, cluster: Cluster | undefined, what: "join" | "sealed entry"): void {
  if (!r3 || cluster === "devnet") return;
  throw new Error(
    cluster === undefined
      ? `this campaign is an R3 question: its ${what} is prepared only when told the cluster ({ cluster: "devnet" }), since the summary trusts it on devnet alone`
      : `this campaign is an R3 question, which only the devnet build has: its ${what} is not prepared for ${cluster}`,
  );
}

/** The summary context's cluster: given when the caller has one, absent otherwise (the summary then trusts what both builds have). */
export const clusterContext = (cluster: Cluster | undefined): { cluster?: Cluster } => (cluster ? { cluster } : {});
