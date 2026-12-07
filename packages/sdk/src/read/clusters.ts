/**
 * Purpose: the per-cluster list (QUESTION-FORMATS-SPEC 1.0.2 section 12: "the SDK learns which instructions, accounts
 *          and enum values each cluster has from a per-cluster list, never from the IDL alone"). The IDL is the devnet
 *          build's, written by Shank with every `question-formats` variant; the mainnet build compiles none of them. So
 *          each cluster names here the kinds its enum knows, the kinds a reader of its build opens, its kind mask, its
 *          instructions, its account tags, its events, its void reasons and config changes, its error codes and whether
 *          it has the expansion's enums. Kind 6, the retired check-in mirror, is known to both builds and read by
 *          neither: it decodes and never opens. Kinds 9 to 19 are known to the devnet build; since Sprint 46 its readers
 *          open kinds 9 and 10, since Sprint 53 kinds 11, 13 and 14, and since Sprint 54 kinds 12, 15, 17 and 18 (kind 12 returned for the
 *          house path; its readers' `has_reader`); kind 16's reader is built and listed by nobody: its field falls when anyone redeems the
 *          reserve's fees, so it is closed [FD 2026-12-01, D54-10].
 * Version: 0.3.4 (Sprint 54's fix rounds, lanes qw and qp-b: the header names the kinds the readers open now; 0.3.2, Sprint 53's fix round: kind 12 is not a reader kind; 0.3.1, Sprint 46, lane qp's shared commit: the devnet build reads kinds 9 and 10; 0.3.0, Sprint 45: P-1's
 *          byte and P-1c's windows, the devnet build's only; 0.2.0, Sprint 44's fix round: one mapper that refuses an
 *          unknown name; "known" and "read" kinds apart; the error blocks by range; instructions by name)
 * Sprint:  44 (the question expansion's scaffold, lane qw; the red team's L-7 and the diff audit's I-4 on lane qp); 45;
 *          46
 *
 * A client picks its cluster from its own configuration (the site's `NEXT_PUBLIC_CLUSTER`, a service's cluster
 * setting), never from the RPC's answers, through the one mapper, `clusterFromName`. tests/sdk/clusters.test.ts holds
 * every list to the program's source: its `cfg(feature)` lines and its readers' dispatch.
 */
import idl from "../idl/brot_markets.json";
import { ConfigChange, ReaderKind, VoidReason } from "../idl/generated/types";
import { ACCOUNT_TAG } from "./constants-accounts";
import { CODES_QUESTIONS } from "./errors/codes-questions";
import { EVENTS } from "./events";
import type { FeedCluster } from "./feeds";
import { QUESTION_CONSTANTS } from "./questions-constants";

/** A cluster the program is built for: the devnet build (the default features) or the mainnet one. */
export type Cluster = FeedCluster;

/** The kinds retired with their numbers kept (spec section 7.10): they decode on every cluster and never open. */
export const RETIRED_KINDS: readonly ReaderKind[] = [ReaderKind.CheckinMirror];

/** Every instruction's number, from the IDL (`discriminant.value`, the first byte of its data), in order. */
const INSTRUCTIONS: readonly number[] = idl.instructions.map((ix) => ix.discriminant.value).sort((a, b) => a - b);
const numberOf = (name: string) => idl.instructions.find((ix) => ix.name === name)?.discriminant.value ?? NaN;

/** The first number the expansion appends to each list (spec section 11). */
export const FIRST_EXPANSION = {
  kind: 9,
  instruction: numberOf("CakeCreate"),
  accountTag: ACCOUNT_TAG.cake,
  event: 45,
  voidReason: VoidReason.ExponentChanged,
  configChange: ConfigChange.Formats,
} as const;

/** The expansion's error blocks (spec section 10): 6301 to 6402, the devnet build's only (but 6322), named or reserved. Rule 3's 6403 to 6408 and the team-act lock's 6411 follow them in every build. */
export const EXPANSION_ERROR_RANGE = { first: 6_301, last: 6_402 } as const;
/** `OutsideMarketWindow`: inside the expansion's blocks, and compiled into every build since Sprint 57's A1. */
export const EVERY_BUILD_EXPANSION_ERROR = 6_322;
/** The codes those blocks name today that only the devnet build has, in error.rs's order (each sprint names the rest of its block). */
export const EXPANSION_ERROR_CODES: readonly number[] = Object.values(CODES_QUESTIONS).filter(
  (code) => code !== EVERY_BUILD_EXPANSION_ERROR,
);

export type ClusterList = {
  /** Every kind byte the build's `ReaderKind` names: any other is `UnknownReaderKind` at row 1. */
  knownKinds: readonly ReaderKind[];
  /**
   * The kinds a reader of this build opens (`readers/mod.rs`): every known kind but the retired one, kinds 9 to 19
   * until their readers' sprints append them, and `PriceAtClose` only where `PRICE_AT_CLOSE_OPENS` is true, which it is
   * not on mainnet (`!cfg!(feature = "mainnet")`: that build never opens kind 8, so its list has no 8). The config's
   * `kinds_enabled` still decides whether one opens now.
   */
  readerKinds: readonly ReaderKind[];
  /** The bits `kinds_enabled` and `house_kinds` accept (`KNOWN_KIND_BITS`): 511 on mainnet, 1,048,575 on devnet. */
  kindBits: number;
  /** Instruction numbers (`discriminant.value`, the data's first byte). */
  instructions: readonly number[];
  accountTags: readonly number[];
  events: readonly number[];
  voidReasons: readonly VoidReason[];
  configChanges: readonly ConfigChange[];
  /** `SubjectSource`, `Format`, `Unit`, `PotSettleMode` and `CakeState` (spec section 11). */
  questionEnums: boolean;
  /**
   * Sprint 45, P-1 (spec section 7.10): the build reads a campaign's `price_failure_house` byte (offset 765) where it
   * classes a void (state/campaign/question_reserve.rs and void_class.rs, `question-formats` only).
   */
  readsPriceFailureByte: boolean;
  /**
   * Sprint 45, P-1c: the PROGRAM's openings refuse gold and equities outside their weekday window (feeds_hours.rs, likewise). The mainnet program
   * did not until Sprint 57's A1, which compiled it into every build; the SDK refuses on every cluster since Sprint 56 (`requireFeedWindow`).
   */
  feedWindows: boolean;
};

const below = <T extends number>(values: readonly T[], first: number) => values.filter((v) => v < first);
const numbers = (e: object) => Object.values(e).filter((v): v is number => typeof v === "number");
const KINDS = numbers(ReaderKind) as ReaderKind[];
const TAGS = Object.values(ACCOUNT_TAG).sort((a, b) => a - b);
const EVENT_NUMBERS = EVENTS.map((e) => e.discriminator);
const K = ReaderKind;
/** The kinds with a reader in every build today; each new reader's sprint appends its kind on devnet. */
const READ_EVERYWHERE = [K.PriceTouch, K.SupplyAtMost, K.DammV2LockedAtLeast, K.StakePoolTvlAtLeast, K.StakeAtLeast];

const DEVNET: ClusterList = {
  knownKinds: KINDS,
  readerKinds: [
    ...READ_EVERYWHERE,
    K.DbcGraduated,
    K.PoolPriceAverage,
    K.PriceAtClose,
    // Sprint 46: the Clock and the stake share (readers/expansion.rs).
    K.ClockAtLeast,
    K.StakeShareAtLeast,
    // Sprint 53: the pool and curve counters (readers/expansion.rs). Kind 12 left in the fix round (red team M3) and returned in
    // Sprint 54, its offset proven on three captured pools.
    K.DammV2FeesAtLeast,
    K.AmmLockedLpAtLeast,
    K.ClmmFeesAtLeast,
    K.DbcGraduatedWithin,
    // Sprint 54: the house-demonstration readers. Kind 16 (K.KaminoReserveFeesAtLeast) is built but NOT listed in `has_reader`:
    // its field is a balance anyone can lower (section 3.2).
    K.PepperGraduated,
    K.KaminoVaultFeesAtLeast,
    K.HubBurnedAtLeast,
    // Sprint 47: the Cake's two answers (readers/expansion.rs).
    K.CakeAnswer,
  ],
  kindBits: QUESTION_CONSTANTS.KNOWN_KIND_BITS,
  instructions: INSTRUCTIONS,
  accountTags: TAGS,
  events: EVENT_NUMBERS,
  voidReasons: numbers(VoidReason) as VoidReason[],
  configChanges: numbers(ConfigChange) as ConfigChange[],
  questionEnums: true,
  readsPriceFailureByte: true,
  feedWindows: true,
};

const MAINNET: ClusterList = {
  knownKinds: below(KINDS, FIRST_EXPANSION.kind),
  // Kind 7 opens there since T-3b (spec section 12), closed by `kinds_enabled` until the audit; kind 8 does not.
  readerKinds: [...READ_EVERYWHERE, K.DbcGraduated, K.PoolPriceAverage],
  kindBits: 2 ** FIRST_EXPANSION.kind - 1,
  instructions: below(INSTRUCTIONS, FIRST_EXPANSION.instruction),
  accountTags: below(TAGS, FIRST_EXPANSION.accountTag),
  events: below(EVENT_NUMBERS, FIRST_EXPANSION.event),
  voidReasons: below(numbers(VoidReason) as VoidReason[], FIRST_EXPANSION.voidReason),
  configChanges: below(numbers(ConfigChange) as ConfigChange[], FIRST_EXPANSION.configChange),
  questionEnums: false,
  readsPriceFailureByte: false,
  feedWindows: true,
};

/** The two lists. */
export const CLUSTERS: Readonly<Record<Cluster, ClusterList>> = { devnet: DEVNET, mainnet: MAINNET };

/** The names a configuration may give: the RPC's cluster names, as the site's builds write them. */
const NAMES: Readonly<Record<string, Cluster>> = { devnet: "devnet", mainnet: "mainnet", "mainnet-beta": "mainnet" };

/**
 * The one mapper from a configured name to a build: "mainnet" and "mainnet-beta" are the mainnet build, "devnet" the
 * devnet one. A missing or empty name keeps the default every client had before, devnet (each caller documents it
 * where it reads the variable); any other name throws, so a mistyped build stops instead of offering another
 * cluster's kinds and instructions.
 */
export function clusterFromName(name: string | null | undefined): Cluster {
  if (name === undefined || name === null || name === "") return "devnet";
  const cluster = NAMES[name];
  if (cluster === undefined) throw new Error(`unknown cluster "${name}": one of ${Object.keys(NAMES).join(", ")}`);
  return cluster;
}

export const clusterKnowsKind = (cluster: Cluster, kind: number): boolean =>
  (CLUSTERS[cluster].knownKinds as readonly number[]).includes(kind);
/** A reader of the cluster's build opens the kind (the config's `kinds_enabled` still decides whether it opens now). */
export const clusterReadsKind = (cluster: Cluster, kind: number): boolean =>
  (CLUSTERS[cluster].readerKinds as readonly number[]).includes(kind);
/** The cluster's build has the instruction named `name` (`B[type]`, the IDL's name), compared by name, not ordinal. */
export const clusterHasInstruction = (cluster: Cluster, name: string): boolean =>
  CLUSTERS[cluster].instructions.includes(numberOf(name));
export const clusterHasAccountTag = (cluster: Cluster, tag: number): boolean =>
  CLUSTERS[cluster].accountTags.includes(tag);
export const clusterHasEvent = (cluster: Cluster, discriminator: number): boolean =>
  CLUSTERS[cluster].events.includes(discriminator);
export const clusterHasVoidReason = (cluster: Cluster, reason: number): boolean =>
  (CLUSTERS[cluster].voidReasons as readonly number[]).includes(reason);
/** The mainnet build defines no code of the expansion's blocks, named or not (6301 to 6402), but 6322 (Sprint 57's A1). */
export const clusterHasErrorCode = (cluster: Cluster, code: number): boolean =>
  cluster === "devnet" ||
  code === EVERY_BUILD_EXPANSION_ERROR ||
  code < EXPANSION_ERROR_RANGE.first ||
  code > EXPANSION_ERROR_RANGE.last;
/** A mask `kinds_enabled` or `house_kinds` may hold on the cluster (`LimitOutOfRange` for any other bit). */
export const kindMaskFits = (cluster: Cluster, mask: number): boolean =>
  ((mask >>> 0) & ~CLUSTERS[cluster].kindBits) === 0;
