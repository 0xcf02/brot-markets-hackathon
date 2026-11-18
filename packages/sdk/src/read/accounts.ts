/**
 * Purpose: the program's own accounts decoded from their bytes (Codama's codecs, from the Shank IDL),
 *          after the checks the program makes before it reads a field: the owner, the exact size, the
 *          type tag and the layout version; the filters that list one kind of them; and the config's terms an
 *          opening and a sealed entry read.
 * Version: 0.3.2 (Sprint 44: the loader's checks exported, `loaderChecked`, for the question expansion's five; 0.3.1,
 *          Sprint 43: the pool window, `decodePoolWindow`; 0.3.0, Sprint 24: the terms of the tier an opening
 *          names, `tierTerms`; 0.2.1, Sprint 23: a layout version per type, the sealed entry's own floor and split,
 *          `origin`, the listing filters, `openedByTeam`)
 * Sprint:  05 (SDK); T9: the Codama client is the SDK's codec layer; 23 (v2 layouts); 24; 43
 *
 * The program refuses an account under another owner, of another size, tag or version, and the SDK
 * refuses the same, so a client never shows a value the program would not read.
 */
import { getBase58Decoder, type Address, type Base58EncodedBytes } from "@solana/kit";

import {
  getCampaignDecoder,
  getEntryDecoder,
  getFornadaDecoder,
  getGlobalConfigDecoder,
  getJoinDecoder,
  getOpeningCreditsDecoder,
  getPoolWindowDecoder,
  getPrizeSponsorDecoder,
  getQuestionMarkerDecoder,
  getTicketDecoder,
  getVoucherDecoder,
  type Campaign,
  type Entry,
  type Fornada,
  type GlobalConfig,
  type Join,
  type OpeningCredits,
  type PoolWindow,
  type PrizeSponsor,
  type QuestionMarker,
  type Ticket,
  type Voucher,
} from "../idl/generated/accounts";
import { Origin, Tier, type TierParams } from "../idl/generated/types";
import { ACCOUNT_LEN, ACCOUNT_TAG, LAYOUT_VERSION, PROGRAM_ID } from "./constants";
import { refuse } from "./errors";

export type { Campaign, Entry, GlobalConfig, Join } from "../idl/generated/accounts";
export type { Fornada, OpeningCredits, PrizeSponsor, QuestionMarker, Ticket, Voucher } from "../idl/generated/accounts";
export type { PoolWindow } from "../idl/generated/accounts";
/** The raw Codama decoders, without the loader's checks, for callers that already made them. */
export { getCampaignDecoder, getEntryDecoder, getGlobalConfigDecoder, getJoinDecoder } from "../idl/generated/accounts";

/** An account as read from the chain: its owner and its bytes. */
export type RawAccount = { readonly owner: Address | string; readonly data: Uint8Array };

/** Why an account is not the program's account of the expected type. */
/** Sprint 44: `BadBool`, a flag byte neither 0 nor 1 in the expansion's accounts (./accounts-questions.ts). */
export type AccountProblem = "WrongOwner" | "WrongLength" | "WrongTag" | "WrongLayoutVersion" | "BadBool";

/** The account fails the program's loader checks, in the program's order. */
export class AccountRefused extends Error {
  constructor(
    readonly problem: AccountProblem,
    readonly expected: keyof typeof ACCOUNT_TAG,
  ) {
    super(`not a ${expected} account of the program: ${problem}`);
    this.name = "AccountRefused";
  }
}

/** The loader's four checks in its order; the bytes when they pass (./accounts-questions.ts uses it too). */
export function loaderChecked(account: RawAccount, kind: keyof typeof ACCOUNT_TAG): Uint8Array {
  if (account.owner !== PROGRAM_ID) throw new AccountRefused("WrongOwner", kind);
  if (account.data.length !== ACCOUNT_LEN[kind]) throw new AccountRefused("WrongLength", kind);
  if (account.data[0] !== ACCOUNT_TAG[kind]) throw new AccountRefused("WrongTag", kind);
  if (account.data[1] !== LAYOUT_VERSION[kind]) throw new AccountRefused("WrongLayoutVersion", kind);
  return account.data;
}
const checked = loaderChecked;

export const decodeGlobalConfig = (account: RawAccount): GlobalConfig =>
  getGlobalConfigDecoder().decode(checked(account, "globalConfig"));
export const decodeCampaign = (account: RawAccount): Campaign =>
  getCampaignDecoder().decode(checked(account, "campaign"));
export const decodeEntry = (account: RawAccount): Entry => getEntryDecoder().decode(checked(account, "entry"));
export const decodeJoin = (account: RawAccount): Join => getJoinDecoder().decode(checked(account, "join"));
/** The scaffold's six types (V5-PROGRAM-SPEC section 3.5), with the same checks. */
export const decodeOpeningCredits = (account: RawAccount): OpeningCredits =>
  getOpeningCreditsDecoder().decode(checked(account, "openingCredits"));
export const decodeQuestionMarker = (account: RawAccount): QuestionMarker =>
  getQuestionMarkerDecoder().decode(checked(account, "questionMarker"));
export const decodePrizeSponsor = (account: RawAccount): PrizeSponsor =>
  getPrizeSponsorDecoder().decode(checked(account, "prizeSponsor"));
export const decodeVoucher = (account: RawAccount): Voucher => getVoucherDecoder().decode(checked(account, "voucher"));
export const decodeFornada = (account: RawAccount): Fornada => getFornadaDecoder().decode(checked(account, "fornada"));
export const decodeTicket = (account: RawAccount): Ticket => getTicketDecoder().decode(checked(account, "ticket"));
/** Sprint 43: Brot's copy of a pool-price campaign's pool record, with the same checks. */
export const decodePoolWindow = (account: RawAccount): PoolWindow =>
  getPoolWindowDecoder().decode(checked(account, "poolWindow"));

/**
 * The `getProgramAccounts` filters that list one kind of the program's accounts: its size and its tag byte, since a
 * size alone no longer names a kind (the v2 config and a campaign are both 1,024 bytes). The loader still checks
 * every account listed; the filters only keep the RPC from sending the others.
 */
export const accountFilters = (kind: keyof typeof ACCOUNT_TAG) =>
  [
    { dataSize: BigInt(ACCOUNT_LEN[kind]) },
    {
      memcmp: {
        offset: 0n,
        bytes: getBase58Decoder().decode(Uint8Array.of(ACCOUNT_TAG[kind])) as Base58EncodedBytes,
        encoding: "base58" as const,
      },
    },
  ] as const;

/** The team keys in use (`GlobalConfig::team`). */
export const teamOf = (config: GlobalConfig): readonly Address[] => config.team.slice(0, config.teamLen);

/** True when `key` is one of the config's team keys in use (`GlobalConfig::is_team`). */
export const isTeamKey = (config: GlobalConfig, key: Address | string): boolean =>
  teamOf(config).includes(key as Address);

/** A baker's whole entry, both sides: what the next join signs as `expected_entry_total` (T10, A-9). */
export const entryTotal = (entry: Entry | null): bigint => (entry ? entry.amountYes + entry.amountNo : 0n);

/** The Loaf tier (`GlobalConfig::loaf`), the table's first slot: a house campaign splits an added prize at its share. */
export const loafTier = (config: GlobalConfig): TierParams => config.tiers.tiers[0];

/**
 * The terms of a paid tier (`GlobalConfig::tier`), slot `Tier − 1`, when the table offers it; `null` for `Tier.None`
 * and for a slot past `count` (the opening refuses those with `TierUnknown`).
 */
export const tierTerms = (config: GlobalConfig, tier: Tier): TierParams | null => {
  const slot = tier - 1;
  return slot >= 0 && slot < config.tiers.count ? (config.tiers.tiers[slot] ?? null) : null;
};

/**
 * What a paid opening of `tier` is charged with (`payment::charge`, V5-PROGRAM-SPEC section 5.1): the tier's exact
 * price and prize share, and the price rules. `TierUnknown` for a tier the table does not offer, as the program.
 */
export const openingParams = (config: GlobalConfig, tier: Tier = Tier.Loaf) => {
  const terms = tierTerms(config, tier);
  if (terms === null) return refuse("TierUnknown");
  const { maxPriceAge, maxPriceConfBps } = config.params;
  return { openingFeeUsd: BigInt(terms.priceUsd), openingPrizeBps: terms.prizeBps, maxPriceAge, maxPriceConfBps };
};

/**
 * What a sealed entry is charged with (`sealed_charge::sealed_terms`): its own floor and split, never a tier's, in
 * the shape the opening's quote reads, and the same price rules.
 */
export const sealedParams = (config: GlobalConfig) => {
  const { maxPriceAge, maxPriceConfBps, sealedFloorUsd, sealedPrizeBps } = config.params;
  return { openingFeeUsd: BigInt(sealedFloorUsd), openingPrizeBps: sealedPrizeBps, maxPriceAge, maxPriceConfBps };
};

/**
 * The terms an opening of `tier` and a sealed entry sign through `params_version`, as the signed-bytes summary names
 * them: the tier's share and prize split (zero for a free opening's tier `None`), the fees, the sealed split and the
 * minimum entry in US$ that the opening converts at its price (section 5.11).
 */
export const signedTerms = (config: GlobalConfig, tier: Tier = Tier.Loaf) => {
  const terms = tierTerms(config, tier);
  return {
    version: config.paramsVersion,
    tier,
    priceUsd: terms === null ? 0n : BigInt(terms.priceUsd),
    feeBps: config.params.feeBps,
    oneSidedFeeBps: config.params.oneSidedFeeBps,
    creatorShareBps: terms?.creatorShareBps ?? 0,
    openingPrizeBps: terms?.prizeBps ?? 0,
    sealedPrizeBps: config.params.sealedPrizeBps,
    minEntryUsd: BigInt(config.params.minEntryUsd),
    minEntryLamports: BigInt(config.params.minEntryLamports),
  };
};

/**
 * A house opening (`origin` `House`): since Sprint 25 the house opener's or a team key's `house_open_campaign`. Its
 * share is Brot's, which `collect_fee` takes, so the program's rule for "no creator share is due" holds for it (I12′;
 * `settle_creator_share` refuses `CreatorShareNotDue`), read from the account alone.
 */
export const houseOpening = (campaign: Pick<Campaign, "origin">): boolean => campaign.origin === Origin.House;

/**
 * The team opened it, v1's `creator_is_team` (Sprint 23's scaffold review): a house opening, or one whose creator was
 * a team key when it opened (before Sprint 25 a team key could still open a paid campaign, recorded `Paid` with no
 * share; since then it opens only house campaigns). Decided off-chain, as the keeper does: `team` is the team at the
 * time of opening, which only the caller knows; the indexer records it at the `CampaignOpened` event, and a reader of
 * the chain alone passes the config's current team (`teamOf`), which names a key added later too.
 */
export const openedByTeam = (
  campaign: Pick<Campaign, "origin" | "creator">,
  team: readonly (Address | string)[],
): boolean => houseOpening(campaign) || team.includes(campaign.creator);
