/**
 * Purpose: what the signed-bytes summary refuses by the per-cluster list (read/clusters.ts; QUESTION-FORMATS-SPEC 1.0.2
 *          section 12): an instruction the cluster's build does not have; an opening whose kind byte no reader of the
 *          cluster's build opens (kind 6, retired, on both; kinds 9 to 19 until their readers; kind 8 on mainnet); a
 *          kind mask with a bit the cluster refuses (`LimitOutOfRange`). Each is untrusted, with its reason, never
 *          described as a trusted act. A summary that was not told its cluster trusts only what both builds have, and
 *          the reader kinds either build has.
 * Version: 0.1.0
 * Sprint:  44 (lane qw's fix round; the red team's L-1, the diff audit's I-1)
 */
import { BrotMarketsInstruction as B } from "../idl/generated/programs";
import {
  CLUSTERS,
  clusterHasInstruction,
  clusterReadsKind,
  kindMaskFits,
  RETIRED_KINDS,
  type Cluster,
} from "../read/clusters";
import { ReaderKind } from "../read/constants";

const OPENINGS: readonly B[] = [B.UserOpenCampaign, B.UserOpenWithCredit, B.HouseOpenCampaign];
const where = (cluster: Cluster | undefined) => (cluster ? `the ${cluster} build` : "either build");

/** A reader of the cluster's build opens `kind`; with no cluster, a reader of either build does. */
const read = (cluster: Cluster | undefined, kind: number) =>
  cluster ? clusterReadsKind(cluster, kind) : clusterReadsKind("devnet", kind) || clusterReadsKind("mainnet", kind);

/** The kind masks an instruction's data carries (the switches' and the house kinds). */
function masksOf(type: B, d: Record<string, any>): number[] {
  if (type === B.AdminSetSwitches) return [d.switches?.kindsEnabled];
  if (type === B.AdminSetLimits) return [d.limits?.houseKinds];
  if (type === B.AdminInitializeConfig) return [d.switches?.kindsEnabled, d.limits?.houseKinds];
  return [];
}

/** Why the cluster's build refuses these bytes, or `null`. */
export function clusterProblem(type: B, d: Record<string, any>, cluster: Cluster | undefined): string | null {
  if (!clusterHasInstruction(cluster ?? "mainnet", B[type]))
    return `${B[type]} exists only in the devnet build${cluster ? "" : ", and the summary was not told the cluster"}`;
  if (OPENINGS.includes(type) && !read(cluster, d.kind)) {
    const name = ReaderKind[d.kind] ?? `kind ${d.kind}`;
    if (RETIRED_KINDS.includes(d.kind)) return `${name} (kind ${d.kind}) is retired: no build opens it`;
    return `no reader of ${where(cluster)} opens ${name} (kind ${d.kind}): the program refuses it`;
  }
  const mask = cluster ?? "mainnet";
  for (const kinds of masksOf(type, d)) {
    if (typeof kinds !== "number" || !kindMaskFits(mask, kinds)) {
      const bits = (kinds >>> 0) & ~CLUSTERS[mask].kindBits;
      return `the kind mask sets bits ${bits >>> 0} that ${cluster ? `the ${cluster} build` : "the mainnet build"} refuses (LimitOutOfRange)`;
    }
  }
  return null;
}
