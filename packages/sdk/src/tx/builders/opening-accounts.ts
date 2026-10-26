/**
 * Purpose: what the three opening builders share (V5-PROGRAM-SPEC sections 5.1 to 5.3 and 5.9): the metric account
 *          (the feed's sponsored account for the price kind, the only one the program accepts there), the campaign
 *          and its vault, the question marker at the PDA of the key the program computes, and `DbcGraduated`'s pool
 *          config after the listed accounts, read-only.
 * Version: 0.1.0
 * Sprint:  25 (house campaigns and Levain credits; moved out of ./campaign.ts, which `buildOpenCampaign` still uses)
 *
 * A builder checks nothing a program rule decides: ../../read/validate/open-campaign.ts mirrors the paid opening's
 * rules for the preview, and the program decides (A-10).
 */
import { AccountRole, type Address, type Instruction } from "@solana/kit";

import { hexToBytes } from "../../read/bytes";
import { Currency, Direction, ReaderKind } from "../../read/constants";
import { questionKey } from "../../read/math/question";
import { campaignAddress, configAddress, questionAddress, sponsoredPriceAddress, vaultAddress } from "../../read/pdas";

/** The schedule's default deadline grid of the question key (V5-PROGRAM-SPEC section 3.2), when none is passed. */
export const DEFAULT_QUESTION_GRID_SECS = 300;

/** The question an opening asks; the price-only and epoch-only fields default to zero. */
export type QuestionArgs = {
  /** Drawn once with `randomCampaignId` and saved before signing: a retry reuses it (T17, A-9). */
  id: bigint;
  kind: ReaderKind;
  direction?: Direction;
  /** Price kind: the Pyth feed id (32 bytes or 64 hex characters); zero for the other kinds. */
  feedId?: Uint8Array | string;
  target: bigint;
  deadlineAt: bigint;
  /** Epoch kinds: the measured epoch; 0 for the others. */
  epoch?: bigint;
};

const feedBytes = (feedId: Uint8Array | string | undefined) =>
  feedId === undefined ? new Uint8Array(32) : typeof feedId === "string" ? hexToBytes(feedId) : feedId;

/**
 * The accounts and the canonical bytes of an opening: the metric account defaults to the feed's sponsored account for
 * the price kind, the other kinds must name theirs; only `DbcGraduated` takes a curve config; the question marker is
 * at the config's `question_deadline_grid_secs` (`questionGridSecs`, 300 by default; any other address is
 * `PdaMismatch`).
 */
export async function openingAccounts(a: {
  args: QuestionArgs;
  metricAccount?: Address;
  curveConfig?: Address;
  questionGridSecs?: number;
}) {
  const feedId = feedBytes(a.args.feedId);
  if (feedId.length !== 32) throw new RangeError("feedId must be 32 bytes");
  const metricAccount =
    a.metricAccount ?? (a.args.kind === ReaderKind.PriceTouch ? await sponsoredPriceAddress(feedId) : undefined);
  if (!metricAccount) throw new RangeError("this kind needs its metric account");
  const graduation = a.args.kind === ReaderKind.DbcGraduated;
  if (graduation !== (a.curveConfig !== undefined)) throw new RangeError("only DbcGraduated takes a curve config");
  const campaign = await campaignAddress(a.args.id);
  const direction = a.args.direction ?? Direction.Above;
  const epoch = a.args.epoch ?? 0n;
  const question = { ...a.args, direction, epoch, metricAccount, currency: Currency.Sol };
  const key = questionKey(question, a.questionGridSecs ?? DEFAULT_QUESTION_GRID_SECS);
  return {
    config: await configAddress(),
    campaign,
    vault: await vaultAddress(campaign),
    question: await questionAddress(key),
    metricAccount,
    feedId,
    direction,
    epoch,
  };
}

/** `ix` with `DbcGraduated`'s pool config after its listed accounts, read-only; `ix` itself without one. */
export const withCurveConfig = (ix: Instruction, curveConfig?: Address): Instruction =>
  curveConfig
    ? { ...ix, accounts: [...(ix.accounts ?? []), { address: curveConfig, role: AccountRole.READONLY }] }
    : ix;
