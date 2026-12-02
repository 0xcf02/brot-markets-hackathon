/**
 * Purpose: what the three opening builders share (V5-PROGRAM-SPEC sections 5.1 to 5.3 and 5.9): the metric account
 *          (the feed's sponsored account for the price kind, the only one the program accepts there), the campaign
 *          and its vault, the question marker at the PDA of the key the program computes, and `DbcGraduated`'s pool
 *          config, or `PoolPriceAverage`'s pool record, mint and two vaults, after the listed accounts, read-only.
 * Version: 0.2.3 (Sprint 54: kind 14 takes the curve config too; 0.2.2, Sprint 43: the pool-price kind's four accounts; 0.2.1, Sprint 29: the currency in the key; the
 *          co-creator and the token tail after the listed accounts)
 * Sprint:  25 (house campaigns and Levain credits; moved out of ./campaign.ts, which `buildOpenCampaign` still uses); 29;
 *          43; 54
 *
 * A builder checks nothing a program rule decides: ../../read/validate/open-campaign.ts mirrors the paid opening's
 * rules for the preview, and the program decides (A-10).
 */
import { AccountRole, type Address, type Instruction, type TransactionSigner } from "@solana/kit";

import { hexToBytes } from "../../read/bytes";
import { Currency, Direction, POOL_OPENING_ACCOUNTS, ReaderKind, readsFeed } from "../../read/constants";
import { fieldsQuestionKey, questionKey } from "../../read/math/question";
import { campaignAddress, configAddress, questionAddress, sponsoredPriceAddress, vaultAddress } from "../../read/pdas";
import { ataAddress, campaignTail, withAccounts, type Usdc } from "./token-tail";

const NO_CO_CREATOR = "11111111111111111111111111111111";

/** The schedule's default deadline grid of the question key (V5-PROGRAM-SPEC section 3.2), when none is passed. */
export const DEFAULT_QUESTION_GRID_SECS = 300;

/** The curve kinds that pass the pool's `PoolConfig` after the listed accounts: kind 5 and, since Sprint 53, kind 14. */
export const takesCurveConfig = (kind: number): boolean =>
  kind === ReaderKind.DbcGraduated || kind === ReaderKind.DbcGraduatedWithin;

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
  /** Sprint 29 (V1): the campaign's currency, `Sol` unless set; part of the question's key. */
  currency?: Currency;
  /** Sprint 47, kind 19: its Cake's content hash (read/cake-key.ts), which its key hashes. */
  contentHash?: Uint8Array;
};

const feedBytes = (feedId: Uint8Array | string | undefined) =>
  feedId === undefined ? new Uint8Array(32) : typeof feedId === "string" ? hexToBytes(feedId) : feedId;

/**
 * The accounts and the canonical bytes of an opening: the metric account defaults to the feed's sponsored account for
 * the price kind, the other kinds must name theirs; only `DbcGraduated` and `DbcGraduatedWithin` take a curve config, and only
 * `PoolPriceAverage` the pool's four accounts (Sprint 43); the question marker is at the config's
 * `question_deadline_grid_secs` (`questionGridSecs`, 300 by default; any other address is `PdaMismatch`).
 */
export async function openingAccounts(a: {
  args: QuestionArgs;
  metricAccount?: Address;
  curveConfig?: Address;
  poolAccounts?: PoolAccounts;
  questionGridSecs?: number;
}) {
  const feedId = feedBytes(a.args.feedId);
  if (feedId.length !== 32) throw new RangeError("feedId must be 32 bytes");
  const metricAccount = a.metricAccount ?? (readsFeed(a.args.kind) ? await sponsoredPriceAddress(feedId) : undefined);
  if (!metricAccount) throw new RangeError("this kind needs its metric account");
  const graduation = takesCurveConfig(a.args.kind);
  if (graduation !== (a.curveConfig !== undefined))
    throw new RangeError("only DbcGraduated and DbcGraduatedWithin take a curve config, and both need it");
  const pool = a.args.kind === ReaderKind.PoolPriceAverage;
  if (pool !== (a.poolAccounts !== undefined) || (pool && a.poolAccounts?.length !== POOL_OPENING_ACCOUNTS))
    throw new RangeError("only PoolPriceAverage takes the pool's record, mint and two vaults, all four");
  const campaign = await campaignAddress(a.args.id);
  const direction = a.args.direction ?? Direction.Above;
  const epoch = a.args.epoch ?? 0n;
  const currency = a.args.currency ?? Currency.Sol;
  const question = { ...a.args, direction, epoch, metricAccount, currency };
  // Sprint 47: kind 19's marker is its Cake's key; with no content hash the slot holds the fields' key, an address the
  // program refuses for kind 19 (`PdaMismatch`), never another question's marker (math/question.ts).
  const cakeless = a.args.kind === ReaderKind.CakeAnswer && a.args.contentHash === undefined;
  const grid = a.questionGridSecs ?? DEFAULT_QUESTION_GRID_SECS;
  const key = cakeless ? fieldsQuestionKey(question, grid) : questionKey(question, grid);
  return {
    config: await configAddress(),
    campaign,
    vault: await vaultAddress(campaign),
    question: await questionAddress(key),
    metricAccount,
    feedId,
    direction,
    epoch,
    currency,
  };
}

/** `PoolPriceAverage`'s four accounts after an opening's listed ones: the pool's record, its token's mint, vault 0, 1. */
export type PoolAccounts = readonly [record: Address, mint: Address, vault0: Address, vault1: Address];

/**
 * `ix` with its kind's accounts after its listed ones, read-only: `DbcGraduated`'s pool config, or `PoolPriceAverage`'s
 * four (Sprint 43); `ix` itself without either.
 */
export const withCurveConfig = (ix: Instruction, curveConfig?: Address, poolAccounts?: PoolAccounts): Instruction => {
  const kind = [...(curveConfig ? [curveConfig] : []), ...(poolAccounts ?? [])];
  const metas = kind.map((address) => ({ address, role: AccountRole.READONLY }));
  return metas.length === 0 ? ix : { ...ix, accounts: [...(ix.accounts ?? []), ...metas] };
};

/** How many accounts an opening of `kind` passes after its listed ones, before the co-creator and the token tail. */
export const kindAccountCount = (kind: number): number =>
  takesCurveConfig(kind) ? 1 : kind === ReaderKind.PoolPriceAverage ? POOL_OPENING_ACCOUNTS : 0;

/** V1 (Sprint 29): an opening's co-creator, who signs too, and its split in bps of the creator share (0 to 10,000). */
export type CoCreator = { signer: TransactionSigner; shareBps: number };

/** The arguments' co-creator fields: the zero address and 0 for none. */
export const coCreatorArgs = (co?: CoCreator) => ({
  coCreator: co?.signer.address ?? (NO_CO_CREATOR as Address),
  coCreatorShareBps: co?.shareBps ?? 0,
});

/**
 * Sprint 29: what follows an opening's listed accounts, in the program's order: the pool config (`DbcGraduated`) or the
 * pool's four (`PoolPriceAverage`, Sprint 43), the co-creator (a read-only signer), then a USDC opening's tail: the
 * token program, the mint, the token vault and, for a paid opening, the payer's ATA.
 */
export async function openingExtras(
  ix: Instruction,
  a: {
    campaign: Address;
    curveConfig?: Address;
    poolAccounts?: PoolAccounts;
    coCreator?: CoCreator;
    usdc?: Usdc;
    payer?: Address;
  },
): Promise<Instruction> {
  const withCurve = withCurveConfig(ix, a.curveConfig, a.poolAccounts);
  const co = a.coCreator
    ? [{ address: a.coCreator.signer.address, role: AccountRole.READONLY_SIGNER, signer: a.coCreator.signer }]
    : [];
  const payer = a.payer && a.usdc ? [await ataAddress(a.payer, a.usdc.mint)] : [];
  const tail = a.usdc ? await campaignTail(a.usdc, a.campaign, payer) : [];
  return withAccounts(withCurve, [...co, ...tail]);
}
