/**
 * Purpose: where a void sends the 10% opening fee, in the signed-bytes summary's words, for the two instructions that
 *          name a void reason: the admin's stage-2 void of a contest (./summary-contest.ts) and a team key's void in the
 *          review window (`team_void_campaign`). The class is `campaign_void_class`'s (read/math/campaign-void.ts) when
 *          the screen read the campaign, P-1's byte included; the rule when it did not. A team void that relabels the
 *          stored reason says when the new reason changes the class, and so the fee's way.
 * Version: 0.2.0 (Sprint 47: an outside-cause relabel of a house failure at P-1's byte 1 is the program's refusal,
 *          `relabelProblem`, by the team and by the admin; 0.1.0, Sprint 45's fix round: moved out of
 *          ./summary-contest.ts; the team void's line (red team L-4); P-1's rule named on a devnet build only)
 * Sprint:  45 (lane qw); 47
 */
import type { Campaign } from "../read/accounts";
import { bytesToHex } from "../read/bytes";
import { CLUSTERS, type Cluster } from "../read/clusters";
import { ReaderKind, SYSTEM_PROGRAM_ID, VoidReason } from "../read/constants";
import { campaignVoidClass, isPythFailure, relabelRefused } from "../read/math/campaign-void";
import { BrotMarketsInstruction as B } from "../idl/generated/programs";
import { ContestDecision } from "../idl/generated/types";
import type { VoidClass } from "../read/math/void";
import { TEAM_VOID_REASONS } from "./decide-contest";

/**
 * A void reason's class decides the 10% opening fee: the program's `is_house_failure` (`void_reason.rs`), Sprint 44's
 * `ExponentChanged` (9) included, which no signer passes (tests/sdk/contract-p1.test.ts holds the list to its source).
 */
export const HOUSE_FAILURES: readonly VoidReason[] = [
  VoidReason.MissedWindow,
  VoidReason.TeamHouseFailure,
  VoidReason.PoolTooQuiet,
  VoidReason.ExponentChanged,
];

/** Sprint 45 (P-1): the rule, when the campaign was not read on a devnet build, for a Pyth failure's reason. */
const P1_RULE =
  " (unless it is a price campaign, kinds 0 and 8, opened while the Pyth-failure switch was on: a Pyth failure is then Brot's, and the fee goes back too)";

/** The class `reason` gives: with the campaign read, `campaign_void_class`'s; unread, the reason's own. */
const classWith = (reason: VoidReason, stored: Campaign | undefined, cluster: Cluster | undefined): VoidClass | null =>
  stored === undefined
    ? HOUSE_FAILURES.includes(reason)
      ? "HouseFailure"
      : "OutsideCause"
    : campaignVoidClass({ ...stored, voidReason: reason }, cluster);

/**
 * What a void with `reason` returns, as the program's `opener_return` decides it: an outside cause keeps the fee; a
 * house failure refunds it, whether an entry landed or not (Sprint 35's fix round, F-02; spec I5′). Unread, a reason
 * P-1 can turn (`StaleFeed`) names both branches on a devnet build, the only one that reads the byte.
 */
export function voidReturns(reason: VoidReason, stored: Campaign | undefined, cluster: Cluster | undefined): string {
  const all = "every entry and the prize go back";
  const devnet = cluster !== undefined && CLUSTERS[cluster].readsPriceFailureByte;
  const rule = stored === undefined && devnet && isPythFailure(ReaderKind.PriceTouch, reason) ? P1_RULE : "";
  if (classWith(reason, stored, cluster) !== "HouseFailure")
    return `${all}, and the 10% opening fee stays with Brot${rule}`;
  if (stored !== undefined && stored.firstBaker === SYSTEM_PROGRAM_ID)
    return "the prize and the 10% opening fee go back to whoever opened (no entry is in the pot)";
  return `${all}, and the 10% opening fee goes back to whoever opened`;
}

/**
 * Sprint 47's fix round: why the program refuses a signer's void of a campaign the screen read (`relabel_allowed`): an
 * outside cause over a house failure at P-1's byte 1, by a team key in review or by the admin at stage 2; `null`
 * otherwise, and when the campaign was not read (the program decides).
 */
export function relabelProblem(
  type: B,
  d: Record<string, any>,
  campaign: string | undefined,
  ctx: { campaigns?: ReadonlyMap<string, Campaign>; cluster?: Cluster },
): string | null {
  const reason =
    type === B.TeamVoidCampaign
      ? d.reason
      : type === B.AdminDecideContest && d.decision === ContestDecision.Void
        ? d.voidReason
        : undefined;
  const stored = campaign === undefined ? undefined : ctx.campaigns?.get(campaign);
  if (reason === undefined || stored === undefined || stored.voidReason === VoidReason.None) return null;
  return relabelRefused(stored, reason, ctx.cluster)
    ? `the program refuses an outside cause over this ${VoidReason[stored.voidReason]}, a house failure at P-1's byte 1 (HouseFailureRelabel): its opening fee goes back to whoever opened`
    : null;
}

const CLASS_WORDS: Record<VoidClass, string> = {
  HouseFailure: "a house failure, the opening fee back to whoever opened",
  OutsideCause: "an outside cause, the opening fee kept by Brot",
};

/**
 * A team key's void (`team_void_campaign`), from its bytes and, when the screen read the campaign, its stored reason:
 * where the fee goes, and whether the signed reason changes the stored one's class (the program records the new reason
 * over the automatic one; since Sprint 47 the program refuses an outside cause over a house failure at byte 1, which
 * `relabelProblem` flags before this line is drawn).
 */
export function teamVoidItem(
  campaign: string,
  d: { reason: VoidReason; noteHash: Uint8Array },
  stored: Campaign | undefined,
  cluster: Cluster | undefined,
): { text: string; lamports: bigint } {
  const base = `Void campaign ${campaign} (${VoidReason[d.reason]}), note hash ${bytesToHex(d.noteHash)}`;
  if (!TEAM_VOID_REASONS.includes(d.reason)) return { text: base, lamports: 0n };
  const was = stored === undefined || stored.voidReason === VoidReason.None ? null : stored.voidReason;
  const before = was === null || was === d.reason ? null : campaignVoidClass(stored!, cluster);
  const after = classWith(d.reason, stored, cluster);
  const relabel =
    before !== null && after !== null && before !== after
      ? `; this changes the stored ${VoidReason[was!]} (${CLASS_WORDS[before]}) into ${CLASS_WORDS[after]}`
      : "";
  return { text: `${base}: ${voidReturns(d.reason, stored, cluster)}${relabel}`, lamports: 0n };
}
