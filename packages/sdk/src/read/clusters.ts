/**
 * Purpose: the per-cluster list (QUESTION-FORMATS-SPEC 1.0.2 section 12: "the SDK learns which instructions, accounts
 *          and enum values each cluster has from a per-cluster list, never from the IDL alone"). The IDL is the devnet
 *          build's, written by Shank with every `question-formats` variant; the mainnet build compiles none of them. So
 *          each cluster names here its reader kinds, its kind mask, its instructions, its account tags, its events, its
 *          void reasons and config changes, its error codes and whether it has the expansion's enums. Kind 6, the
 *          retired check-in mirror, is in both builds' enum and in neither list of kinds: it decodes and never opens.
 * Version: 0.1.0
 * Sprint:  44 (the question expansion's scaffold, lane qw; the red team's L-7 and the diff audit's I-4 on lane qp)
 *
 * A client picks its cluster from its own configuration (the site's `NEXT_PUBLIC_CLUSTER`, a service's cluster
 * setting), the same name it passes as `FeedCluster` today, never from the RPC's answers: `clusterFromName`.
 * tests/sdk/clusters.test.ts holds every list to the program's source and its `cfg(feature)` lines.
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

export type ClusterList = {
  /** Every kind byte the build's `ReaderKind` names: any other is `UnknownReaderKind` at row 1. */
  knownKinds: readonly ReaderKind[];
  /** The kinds whose opening the build compiles: the known ones but the retired, and on mainnet `PriceAtClose`. */
  kinds: readonly ReaderKind[];
  /** The bits `kinds_enabled` and `house_kinds` accept (`KNOWN_KIND_BITS`): 511 on mainnet, 1,048,575 on devnet. */
  kindBits: number;
  /** Instruction numbers (`BrotMarketsInstruction`, the data's first byte). */
  instructions: readonly number[];
  accountTags: readonly number[];
  events: readonly number[];
  voidReasons: readonly VoidReason[];
  configChanges: readonly ConfigChange[];
  /** `SubjectSource`, `Format`, `Unit`, `PotSettleMode` and `CakeState` (spec section 11). */
  questionEnums: boolean;
};

const below = <T extends number>(values: readonly T[], first: number) => values.filter((v) => v < first);
const numbers = (e: object) => Object.values(e).filter((v): v is number => typeof v === "number");
const KINDS = numbers(ReaderKind) as ReaderKind[];
const TAGS = Object.values(ACCOUNT_TAG).sort((a, b) => a - b);
const EVENT_NUMBERS = EVENTS.map((e) => e.discriminator);
const opens = (known: readonly ReaderKind[], refused: readonly ReaderKind[]) =>
  known.filter((k) => !RETIRED_KINDS.includes(k) && !refused.includes(k));

const DEVNET: ClusterList = {
  knownKinds: KINDS,
  kinds: opens(KINDS, []),
  kindBits: QUESTION_CONSTANTS.KNOWN_KIND_BITS,
  instructions: INSTRUCTIONS,
  accountTags: TAGS,
  events: EVENT_NUMBERS,
  voidReasons: numbers(VoidReason) as VoidReason[],
  configChanges: numbers(ConfigChange) as ConfigChange[],
  questionEnums: true,
};

const MAINNET_KINDS = below(KINDS, FIRST_EXPANSION.kind);
const MAINNET: ClusterList = {
  knownKinds: MAINNET_KINDS,
  // `PRICE_AT_CLOSE_OPENS` (readers/price_close.rs) refuses kind 8 in the mainnet build; kind 7 opens there since T-3b
  // (spec section 12), closed by `kinds_enabled` until the audit.
  kinds: opens(MAINNET_KINDS, [ReaderKind.PriceAtClose]),
  kindBits: 2 ** FIRST_EXPANSION.kind - 1,
  instructions: below(INSTRUCTIONS, FIRST_EXPANSION.instruction),
  accountTags: below(TAGS, FIRST_EXPANSION.accountTag),
  events: below(EVENT_NUMBERS, FIRST_EXPANSION.event),
  voidReasons: below(numbers(VoidReason) as VoidReason[], FIRST_EXPANSION.voidReason),
  configChanges: below(numbers(ConfigChange) as ConfigChange[], FIRST_EXPANSION.configChange),
  questionEnums: false,
};

/** The two lists. */
export const CLUSTERS: Readonly<Record<Cluster, ClusterList>> = { devnet: DEVNET, mainnet: MAINNET };

/** A cluster from a configured name: "mainnet-beta" and "mainnet" are the mainnet build, anything else devnet's. */
export const clusterFromName = (name: string | null | undefined): Cluster =>
  name === "mainnet-beta" || name === "mainnet" ? "mainnet" : "devnet";

export const clusterKnowsKind = (cluster: Cluster, kind: number): boolean =>
  (CLUSTERS[cluster].knownKinds as readonly number[]).includes(kind);
/** The build compiles the kind's opening (the config's `kinds_enabled` still decides whether it opens now). */
export const clusterOpensKind = (cluster: Cluster, kind: number): boolean =>
  (CLUSTERS[cluster].kinds as readonly number[]).includes(kind);
export const clusterHasInstruction = (cluster: Cluster, instruction: number): boolean =>
  CLUSTERS[cluster].instructions.includes(instruction);
export const clusterHasAccountTag = (cluster: Cluster, tag: number): boolean =>
  CLUSTERS[cluster].accountTags.includes(tag);
export const clusterHasEvent = (cluster: Cluster, discriminator: number): boolean =>
  CLUSTERS[cluster].events.includes(discriminator);
export const clusterHasVoidReason = (cluster: Cluster, reason: number): boolean =>
  (CLUSTERS[cluster].voidReasons as readonly number[]).includes(reason);
/** The error codes of the expansion's blocks (6301 to 6400, spec section 10), the devnet build's only. */
export const EXPANSION_ERROR_CODES: readonly number[] = Object.values(CODES_QUESTIONS);
/** The mainnet build defines no code of the expansion's blocks. */
export const clusterHasErrorCode = (cluster: Cluster, code: number): boolean =>
  cluster === "devnet" || !EXPANSION_ERROR_CODES.includes(code);
/** A mask `kinds_enabled` or `house_kinds` may hold on the cluster (`LimitOutOfRange` for any other bit). */
export const kindMaskFits = (cluster: Cluster, mask: number): boolean =>
  ((mask >>> 0) & ~CLUSTERS[cluster].kindBits) === 0;
