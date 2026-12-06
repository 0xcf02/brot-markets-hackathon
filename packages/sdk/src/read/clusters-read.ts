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
 * Version: 0.2.0 (the Sprint 57 fix round: a narrower `ReadList`, renamed helpers, its own entry and an import rule; 0.1.0)
 * Sprint:  57 (lane qs, A4 [FD 2026-12-04, "Sprint 57 (Recomendado)"])
 *
 * A read-only path passes `"read"` as the mode of `campaignVoidClass` and its kin; every other caller keeps the default,
 * `"offer"`. The read list has its own, narrower type (`ReadList`): only what a reader decodes, never an instruction, a reader
 * kind, a kind mask or a window, which a send could take for what the program accepts. It is NOT exported by `@brot/sdk/read`
 * (the site's and the summary's barrel) but by its own entry, `@brot/sdk/service-read`, and `.dependency-cruiser.cjs` keeps `tx/`
 * and `app/` from importing this file. The keeper's house opener never reads this list: it offers by `CLUSTERS` (feed hours).
 */
import { CLUSTERS, type Cluster, type ClusterList } from "./clusters";

/** `"offer"`: the cluster's own build (what the site and the summary trust). `"read"`: the union of both builds, for a service. */
export type ReadMode = "offer" | "read";

/**
 * What a service decodes from the chain, and nothing a send could take: the events, void reasons, config changes, reader kinds
 * (as enum values, not as openable kinds) and account tags the SDK decodes, and whether P-1's byte (offset 765) is applied.
 */
export type ReadList = Pick<
  ClusterList,
  "events" | "voidReasons" | "configChanges" | "knownKinds" | "accountTags" | "readsPriceFailureByte"
>;

const join = <T extends number>(a: readonly T[], b: readonly T[]): readonly T[] =>
  [...new Set([...a, ...b])].sort((x, y) => x - y);

/** The union of two builds' lists: every number either has, and the P-1 flag if either sets it. */
function union(a: ClusterList, b: ClusterList): ReadList {
  return {
    events: join(a.events, b.events),
    voidReasons: join(a.voidReasons, b.voidReasons),
    configChanges: join(a.configChanges, b.configChanges),
    knownKinds: join(a.knownKinds, b.knownKinds),
    accountTags: join(a.accountTags, b.accountTags),
    readsPriceFailureByte: a.readsPriceFailureByte || b.readsPriceFailureByte,
  };
}

/** The read lists: each cluster's list joined with the other's, so a service of either cluster reads the larger build. */
export const READ_LISTS: Readonly<Record<Cluster, ReadList>> = {
  devnet: union(CLUSTERS.devnet, CLUSTERS.mainnet),
  mainnet: union(CLUSTERS.mainnet, CLUSTERS.devnet),
};

/** The read list of `cluster`'s service. */
export const readListOf = (cluster: Cluster): ReadList => READ_LISTS[cluster];

/** A service of `cluster` decodes an event of this discriminator (the build's own list is `clusterHasEvent`). */
export const serviceReadsEvent = (cluster: Cluster, discriminator: number): boolean =>
  READ_LISTS[cluster].events.includes(discriminator);

/** A service reads an event the cluster's own build lacks: the program that emitted it is ahead of the build the service is set for. */
export const eventAheadOfBuild = (cluster: Cluster, discriminator: number): boolean =>
  serviceReadsEvent(cluster, discriminator) && !CLUSTERS[cluster].events.includes(discriminator);

/** Whether P-1's byte is applied by a caller of `mode` on `cluster`: the build's own flag (`"offer"`, the default) or the read list's. */
export const appliesPriceFailureByte = (cluster: Cluster, mode: ReadMode = "offer"): boolean =>
  mode === "read" ? READ_LISTS[cluster].readsPriceFailureByte : CLUSTERS[cluster].readsPriceFailureByte;
