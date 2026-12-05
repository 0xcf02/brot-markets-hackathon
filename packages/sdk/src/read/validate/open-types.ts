/**
 * Purpose: the input and the verdict of `validateOpenCampaign` (./open-campaign.ts, which re-exports both): what the
 *          preview passes (the arguments, the config, the chain's clock, the accounts the opening reads, the build) and
 *          what the opening will store and charge, or the first refusal with its row of TP 3.4.10.
 * Version: 0.1.0 (moved out of ./open-campaign.ts, which passed 200 lines; the types unchanged)
 * Sprint:  45 (lane qw's fix round); the types are Sprints 05 to 37b's
 */
import type { Address } from "@solana/kit";

import type { GlobalConfig, RawAccount } from "../accounts";
import type { CakeQuestion } from "../cake-key";
import type { EpochPace } from "./cake-create";
import type { EpochSchedule } from "../chain/epoch";
import type { Cluster } from "../clusters";
import type { Currency, Tier } from "../constants";
import type { BrotRefusal } from "../errors";
import type { ChainClock, FetchedAccount, Payment } from "../quote";
import type { AccountShape } from "./open-accounts";
import type { OpenArgs } from "./open-rules";

export type OpenCampaignCheckInput = {
  /** The signing wallet: a team key is refused (`TeamKeyOpensHouse`); it opens only house campaigns (Sprint 25). */
  signer: string;
  args: OpenArgs;
  /** The decoded `GlobalConfig`, or `null` if it does not exist. */
  config: GlobalConfig | null;
  /** The chain's clock (Clock sysvar), never the device's (A-7). */
  clock: ChainClock & { epoch: bigint };
  /** The account placed in the metric slot, as fetched (`null`: it does not exist). */
  metricAddress: string;
  metric: FetchedAccount | null;
  /** The sponsored SOL/USD account as fetched (`null`: it does not exist). Read at every opening. */
  solUsd: FetchedAccount | null;
  /** The campaign PDA and its vault as they stand now (row 10). */
  campaignAccount: AccountShape;
  vaultAccount: AccountShape;
  /** The question marker's PDA as it stands now (section 5.9): an existing marker is a duplicate question. */
  questionAccount: AccountShape;
  /** The target build, devnet's when absent (`clusterFromName`): its feeds, its kinds, its curve floor (85 SOL). */
  build?: { feeds?: Cluster; dbcMinGraduationLamports?: bigint };
  epochSchedule?: EpochSchedule;
  /** `StakeAtLeast` and `StakeShareAtLeast`: the vote account's stake in the current epoch. */
  voteStake?: bigint | null;
  /** `StakeShareAtLeast` (Sprint 46): the cluster's total stake in the current epoch (`sol_get_epoch_stake` of null). */
  clusterStake?: bigint | null;
  /** `DbcGraduated` only: the account placed after the ten slots (the pool's config), as fetched (`null`: absent). */
  curveConfigAddress?: string;
  curveConfig?: FetchedAccount | null;
  /** `PoolPriceAverage` only: the pool's record, its token's mint and its two vaults, as fetched (Sprint 43). */
  poolAccounts?: readonly FetchedAccount[];
  /** Sprint 37b: whether a named co-creator signs in its slot (`CoCreatorNotSigner`); true unless said. */
  coCreatorSigns?: boolean;
  /**
   * Sprint 47, kind 19: the Cake the same transaction creates first (`cake_create`, ./cake-create.ts): its question,
   * each stake pool read, a pool question's pace, a house demonstration's operators.
   */
  cake?: {
    question: CakeQuestion;
    pools: readonly (RawAccount | null)[];
    pace?: EpochPace;
    operators?: readonly Address[];
    /** Sprint 55, an R3 question: the `LedgerRules` account read at its PDA, `null` where it does not exist (`ledger_birth::rule_allowed`). */
    ledgerRules?: RawAccount | null;
  };
};

/** What the opening will store and charge, or the first refusal with its row of TP 3.4.10. */
export type OpenCampaignCheck =
  | {
      ok: true;
      tier: Tier;
      /** Sprint 37b: the opening's currency; a USDC one's payment and minimum entry are in units. */
      currency: Currency;
      entriesCloseAt: bigint;
      reviewWindowSecs: number;
      minEntryLamports: bigint;
      priceExponent: number;
      payment: Payment;
      /** The question's key and its marker's address (section 5.9). */
      questionKey: Uint8Array;
      question: string;
    }
  | { ok: false; refusal: BrotRefusal; row: number | null };
