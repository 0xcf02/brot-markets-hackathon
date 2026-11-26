/**
 * Purpose: what the screen read, so the signed-bytes summary can name it in words (./summary-brot.ts): the campaign a
 *          join points at, an opening's price exponent and terms, the cluster, and a kind 19 campaign's Cake; and what
 *          the transaction itself says around each instruction (`contextAt`): the contests an earlier one opens, and
 *          the kind 19 campaigns a later one opens (`cakeOpenedNext`, for a Cake's creation).
 * Version: 0.1.0 (moved out of ./summary-brot.ts when Sprint 47's fix round added `cakes`)
 * Sprint:  05 (SDK); 47
 */
import type { Instruction } from "@solana/kit";

import type { Cake, Pot } from "../idl/generated/accounts";
import { BrotMarketsInstruction as B, parseBrotMarketsInstruction } from "../idl/generated/programs";
import { ReaderKind } from "../idl/generated/types";
import type { Campaign } from "../read/accounts";
import type { Cluster } from "../read/clusters";
import { PROGRAM_ID } from "../read/constants";
import { contestsOpened } from "./summary-contest";
import type { OpeningTerms } from "./summary-open";

/** What the screen read, so the summary can name it in words. */
export type SummaryContext = {
  /** The campaign at each address a join or a contest's act (its opening or escalation, re-read, decision) names. */
  campaigns?: ReadonlyMap<string, Campaign>;
  /** Set by the summary itself: the campaigns an earlier instruction of the same transaction opens a contest on. */
  contestsOpenedEarlier?: ReadonlySet<string>;
  /** A referral link: the cluster's rent for its 96-byte account (`rentExemptMinimum`), which the referee pays. */
  linkRent?: bigint;
  /** An opening on the price kind: the price account's exponent (`validateOpenCampaign`'s `priceExponent`). */
  priceExponent?: number;
  /** An opening or a sealed entry: the config's terms, shown when their version is the one the bytes bind. */
  terms?: OpeningTerms;
  /** Sprint 44: the cluster the bytes go to, from configuration; without it only what both builds have is trusted. */
  cluster?: Cluster;
  /** Sprint 47: a kind 19 campaign's Cake at its address, so an entry names the answer its side backs. */
  cakes?: ReadonlyMap<string, Cake>;
  /** Sprint 49: the pot at each address a join, a prize or an act names, as the screen read it (its currency). */
  pots?: ReadonlyMap<string, Pot>;
  /** Sprint 51: a race on Pyth prices, by pot address: each subject's sponsored price account a join passes (from its Cake). */
  races?: ReadonlyMap<string, readonly string[]>;
  /** Set by the summary itself: the campaigns a later instruction of the same transaction opens on kind 19. */
  cakeOpenedNext?: ReadonlySet<string>;
};

/**
 * The context of instruction `index`: the screen's, with what the transaction itself says around it: the contests an
 * earlier instruction opens (S1), and the kind 19 campaigns a later one opens (a Cake's creation, red team L2).
 */
export function contextAt(
  instructions: readonly Instruction[],
  index: number,
  ctx: SummaryContext = {},
): SummaryContext {
  const opened = contestsOpened(instructions.slice(0, index));
  const next = cakeOpenedNext(instructions.slice(index + 1));
  return {
    ...ctx,
    ...(opened.size === 0 ? {} : { contestsOpenedEarlier: opened }),
    ...(next.size === 0 ? {} : { cakeOpenedNext: next }),
  };
}

const OPENINGS: readonly B[] = [B.UserOpenCampaign, B.HouseOpenCampaign, B.UserOpenWithCredit];

/** The campaigns `later` opens on kind 19 (red team L2: a Cake's creation names its opening only when one follows). */
export function cakeOpenedNext(later: readonly Instruction[]): Set<string> {
  const opened = later.flatMap((ix) => {
    if (ix.programAddress !== PROGRAM_ID) return [];
    try {
      const p = parseBrotMarketsInstruction(ix as never);
      const campaign = (p.accounts as Record<string, { address: string }>).campaign?.address;
      const kind = (p.data as Record<string, any>).kind;
      return OPENINGS.includes(p.instructionType) && kind === ReaderKind.CakeAnswer && campaign ? [campaign] : [];
    } catch {
      return [];
    }
  });
  return new Set(opened);
}
