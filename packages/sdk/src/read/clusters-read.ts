/**
 * Purpose: what a SERVICE reads, split from what a build OFFERS (QUESTION-FAMILY-BEFORE-MAINNET A4; QUESTION-FORMATS-SPEC
 *          section 18 item 10, "services first"; the Sprint 56 red team's M2). `CLUSTERS` (./clusters.ts) is the offer list: what
 *          a cluster's program build has, which the site, the summary, the creation box, the pot gate and the checks follow. A
 *          read-only path (the indexer, the API and the keeper decoding events and classing a stored void) must read an
 *          upgraded program's events and P-1's byte BEFORE the mainnet program is upgraded, or it would class a Pyth void as an
 *          outside cause while the program pays Brot's fee back. So each cluster has a second list, the read list: the union of
 *          the two builds' lists. The old mainnet program never emits an event of the expansion (45 and up) and never writes
 *          offset 765, so reading ahead changes nothing for today's mainnet accounts and events; it only stops the services
 *          being wrong on the day the program grows. Nothing here changes what anything offers.
 * Version: 0.1.0
 * Sprint:  57 (lane qs, A4 [FD 2026-12-04, "Sprint 57 (Recomendado)"])
 *
 * A read-only path passes `"read"` as the mode; every other caller keeps the default, `"offer"`. A path that both reads and
 * offers (the keeper opening house campaigns) reads with `"read"` and offers by `CLUSTERS`: it never mixes the two in one call.
 */
import { CLUSTERS, type Cluster, type ClusterList } from "./clusters";

/** `"offer"`: the cluster's own build (what the site and the summary trust). `"read"`: the union of both builds, for a service. */
export type ReadMode = "offer" | "read";

const join = <T extends number>(a: readonly T[], b: readonly T[]): readonly T[] =>
  [...new Set([...a, ...b])].sort((x, y) => x - y);

/** The union of two builds' lists: every number either has, and every flag either sets. */
function union(a: ClusterList, b: ClusterList): ClusterList {
  return {
    knownKinds: join(a.knownKinds, b.knownKinds),
    readerKinds: join(a.readerKinds, b.readerKinds),
    kindBits: Math.max(a.kindBits, b.kindBits),
    instructions: join(a.instructions, b.instructions),
    accountTags: join(a.accountTags, b.accountTags),
    events: join(a.events, b.events),
    voidReasons: join(a.voidReasons, b.voidReasons),
    configChanges: join(a.configChanges, b.configChanges),
    questionEnums: a.questionEnums || b.questionEnums,
    readsPriceFailureByte: a.readsPriceFailureByte || b.readsPriceFailureByte,
    feedWindows: a.feedWindows || b.feedWindows,
  };
}

/** The read lists: each cluster's own build joined with the other's, so a service of either cluster reads the larger build. */
export const READ_LISTS: Readonly<Record<Cluster, ClusterList>> = {
  devnet: union(CLUSTERS.devnet, CLUSTERS.mainnet),
  mainnet: union(CLUSTERS.mainnet, CLUSTERS.devnet),
};

/** The list a caller of `mode` follows for `cluster`: the build's own (`"offer"`, the default) or the read list. */
export const listFor = (cluster: Cluster, mode: ReadMode = "offer"): ClusterList =>
  mode === "read" ? READ_LISTS[cluster] : CLUSTERS[cluster];

/** A service of `cluster` decodes an event of this discriminator: the read list has it (the build's own list is `clusterHasEvent`). */
export const clusterReadsEvent = (cluster: Cluster, discriminator: number): boolean =>
  READ_LISTS[cluster].events.includes(discriminator);
