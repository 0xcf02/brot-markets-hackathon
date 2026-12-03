/**
 * Purpose: the summary of the two free openings (A-3; V5-PROGRAM-SPEC sections 5.2 and 5.3), from their own bytes:
 *          the question each asks, its deadline, who opens it and with what (one Levain credit of a tier, or the
 *          house's own right), that nothing is charged, where the creator share goes, the three rents, and the terms
 *          bound through `params_version`. Neither takes anything from the opener's wallet but rents, which come
 *          back at close.
 * Version: 0.2.2 (Sprint 54: the operator keys a house demonstration names; 0.2.1, Sprint 29: a co-creator named in words, V1 built; 0.1.1, the review round)
 * Sprint:  25 (house campaigns and Levain credits); 29; 54
 */
import { Tier } from "../read/constants";
import { formatUtc } from "../read/format";
import { operatorsText } from "./summary-house-operators";

/** The all-zero key: no co-creator. */
const NOBODY = "11111111111111111111111111111111";
const tierName = (tier: number) => Tier[tier] ?? `tier byte ${tier}`;
const rents = (question: string) =>
  `plus the rents of the campaign, its vault and its question marker ${question} (returned at close; the marker refuses a question already asked)`;

/**
 * Sprint 29 (V1): a co-creator the arguments name, who signs too, and its part of the creator share; the program
 * refuses it while the CO_CREATOR switch is off (`FeatureDisabled`) and a split above 10,000 bps (0 to 10,000 since Sprint 29b).
 */
export function coCreatorText(d: Record<string, any>): string {
  if (d.coCreatorShareBps === 0 && String(d.coCreator) === NOBODY) return "";
  const pct = (Number(d.coCreatorShareBps) / 100).toFixed(2);
  return `; with co-creator ${d.coCreator}, who signs too and takes ${d.coCreatorShareBps} bps (${pct}%) of the creator share (refused while the CO_CREATOR switch is off)`;
}

/** `user_open_with_credit`: one credit of the tier spent from the creator's own record. */
export function describeCreditOpening(
  d: Record<string, any>,
  a: Record<string, { address: string }>,
  what: string,
  curve: string,
): { text: string; lamports: bigint } {
  const co = coCreatorText(d);
  return {
    text: `Open campaign #${d.id} on ${what}${curve}, deadline ${formatUtc(d.deadlineAt)}; created by ${a.creator.address} with one ${tierName(d.tier)} Levain credit from its record ${a.credits.address}, which this spends for good (a cancel does not give it back): nothing is paid, the prize is 0 unless the creator adds its own, and the creator keeps the ${tierName(d.tier)} tier's share; ${rents(a.question.address)}; refused for a team key, for the admin, without a record, after the credits expire or with no ${tierName(d.tier)} credit left; under creation rules version ${d.expectedParamsVersion}${co}`,
    lamports: 0n,
  };
}

/** `house_open_campaign`: the house opener's or a team key's free campaign, its share Brot's. */
export function describeHouseOpening(
  d: Record<string, any>,
  a: Record<string, { address: string }>,
  what: string,
  curve: string,
  data?: ArrayLike<number>,
): { text: string; lamports: bigint } {
  return {
    text: `Open house campaign #${d.id} on ${what}${curve}, deadline ${formatUtc(d.deadlineAt)}; opened by ${a.opener.address} (the house opener or a team key, never the admin), free and never counted as open: no prize, and its creator share goes to Brot's fee vault with the fee; ${rents(a.question.address)}; a team key that opens it cannot confirm, void or contest it, and the only team key cannot open it; under creation rules version ${d.expectedParamsVersion}${operatorsText(data, Number(d.kind))}`,
    lamports: 0n,
  };
}
