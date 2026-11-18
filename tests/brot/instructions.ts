/**
 * Purpose: builders for every instruction of the program, with the accounts in the frozen order of
 *          programs/brot-markets/src/instructions/mod.rs, and helpers that tamper with one slot or
 *          the data for the negative tests.
 * Version: 0.0.7 (Sprint 36's fix round: the fee recipient's account in instructions 0 and 3; 0.0.6, Sprint 28: the
 *          join's Turbo bound; 0.0.5, Sprint 27: the join's SOL/USD slot)
 * Sprint:  02 (pot core on Pinocchio); Sprint 03 adds `resolve_campaign` and the opening's new
 *          arguments, frozen at its opening; 23; 24; 27
 */
import { AccountRole, type Address, type Instruction, type TransactionSigner } from "@solana/kit";

import {
  DEFAULT_FORNADA_LIMITS,
  DEFAULT_LIMITS,
  DEFAULT_SCHEDULE,
  DEFAULT_SWITCHES,
  DEFAULT_TIERS,
} from "./config-defaults";
import { encode } from "./layouts";
import * as P from "./program";
import { questionKeyOf } from "./question";
import * as S from "./structs";
import * as SC from "./structs-config";
import { FORMATS_SECTION } from "./structs-questions";

type Meta = { address: Address; role: AccountRole; signer?: TransactionSigner };
export const ro = (address: Address): Meta => ({ address, role: AccountRole.READONLY });
export const rw = (address: Address): Meta => ({ address, role: AccountRole.WRITABLE });
export const signer = (s: TransactionSigner, writable = false): Meta => ({
  address: s.address,
  role: writable ? AccountRole.WRITABLE_SIGNER : AccountRole.READONLY_SIGNER,
  signer: s,
});
export const eventSlots = (): Meta[] => [ro(P.EVENT_AUTHORITY), ro(P.PROGRAM_ID)];
export const data = (discriminator: number, args: Uint8Array = new Uint8Array()) =>
  Uint8Array.of(discriminator, ...args);
export const ix = (accounts: Meta[], bytes: Uint8Array): Instruction => ({
  programAddress: P.PROGRAM_ID,
  accounts,
  data: bytes,
});

/** The creation parameters of a fresh config, as the founder decided them (D-b, P-5, ...). */
export type CreationParams = Record<string, unknown>;

/** `admin_initialize_config`; each v2 section the call leaves out is Sprint 23's default (./config-defaults.ts). */
export async function initializeConfigIx(a: {
  authority: TransactionSigner;
  admin: Address;
  feeRecipient: Address;
  params: CreationParams;
  tiers?: CreationParams;
  schedule?: CreationParams;
  limits?: CreationParams;
  switches?: CreationParams;
}) {
  const args = encode(S.INITIALIZE_CONFIG_ARGS, {
    admin: a.admin,
    fee_recipient: a.feeRecipient,
    params: a.params,
    tiers: a.tiers ?? DEFAULT_TIERS,
    schedule: a.schedule ?? DEFAULT_SCHEDULE,
    limits: a.limits ?? DEFAULT_LIMITS,
    switches: a.switches ?? DEFAULT_SWITCHES,
  });
  const accounts = [signer(a.authority, true), rw(await P.configPda()), rw(await P.feeVaultPda())];
  accounts.push(ro(await P.programDataPda()), ro(P.SYSTEM_PROGRAM_ID), ...eventSlots(), ro(a.feeRecipient));
  return ix(accounts, data(P.IX.ADMIN_INITIALIZE_CONFIG, args));
}

/** The four-slot shape of the admin and team instructions: signer, config, the event slots. */
async function configIx(who: TransactionSigner, discriminator: number, args?: Uint8Array) {
  return ix([signer(who), rw(await P.configPda()), ...eventSlots()], data(discriminator, args));
}

export const setTeamIx = (admin: TransactionSigner, team: Address[], teamLen = team.length) =>
  configIx(admin, P.IX.ADMIN_SET_TEAM, encode(S.SET_TEAM_ARGS, { team_len: teamLen, team }));
export const setCreationParamsIx = (admin: TransactionSigner, params: CreationParams) =>
  configIx(admin, P.IX.ADMIN_SET_CREATION_PARAMS, encode(S.CREATION_PARAMS, params));
/** Sprint 36's fix round: the recipient's own account after the event slots, the System Program's. */
export async function setFeeRecipientIx(admin: TransactionSigner, feeRecipient: Address) {
  const args = encode(S.SET_FEE_RECIPIENT_ARGS, { fee_recipient: feeRecipient });
  const accounts = [signer(admin), rw(await P.configPda()), ...eventSlots(), ro(feeRecipient)];
  return ix(accounts, data(P.IX.ADMIN_SET_FEE_RECIPIENT, args));
}
export const transferAdminIx = (admin: TransactionSigner, newAdmin: Address) =>
  configIx(admin, P.IX.ADMIN_TRANSFER_ADMIN, encode(S.TRANSFER_ADMIN_ARGS, { new_admin: newAdmin }));
export const acceptAdminIx = (newAdmin: TransactionSigner) => configIx(newAdmin, P.IX.ADMIN_ACCEPT_ADMIN);
export const pauseEntriesIx = (teamMember: TransactionSigner) => configIx(teamMember, P.IX.TEAM_PAUSE_ENTRIES);
export const resumeEntriesIx = (admin: TransactionSigner) => configIx(admin, P.IX.ADMIN_RESUME_ENTRIES);
// Sprint 23: the six v2 section setters, each over its whole section.
export const setTiersIx = (admin: TransactionSigner, tiers: CreationParams) =>
  configIx(admin, P.IX.ADMIN_SET_TIERS, encode(SC.TIER_TABLE, tiers));
export const setScheduleIx = (admin: TransactionSigner, schedule: CreationParams) =>
  configIx(admin, P.IX.ADMIN_SET_SCHEDULE, encode(SC.SCHEDULE_PARAMS, schedule));
/** Sprint 30: the limits, then the Fornada's (their defaults unless `fornada` names them). */
export const setLimitsIx = (admin: TransactionSigner, limits: CreationParams, fornada = DEFAULT_FORNADA_LIMITS) =>
  configIx(admin, P.IX.ADMIN_SET_LIMITS, encode(SC.SET_LIMITS_ARGS, { limits, fornada }));
export const setRolesIx = (admin: TransactionSigner, roles: CreationParams) =>
  configIx(admin, P.IX.ADMIN_SET_ROLES, encode(SC.ROLE_KEYS, roles));
export const setSwitchesIx = (admin: TransactionSigner, switches: CreationParams) =>
  configIx(admin, P.IX.ADMIN_SET_SWITCHES, encode(SC.SWITCHES, switches));
export const setKindParamsIx = (admin: TransactionSigner, kindParams: CreationParams) =>
  configIx(admin, P.IX.ADMIN_SET_KIND_PARAMS, encode(SC.KIND_PARAMS, kindParams));
/** Sprint 44: the formats section (78, QUESTION-FORMATS-SPEC section 12), the devnet build's only. */
export const setFormatsIx = (admin: TransactionSigner, section: CreationParams) =>
  configIx(admin, P.IX.ADMIN_SET_FORMATS, encode(FORMATS_SECTION, section));

export type OpenArgs = {
  id: bigint;
  /** The tier byte (Sprint 24): 0 `None`, a team key's free opening; 1 Loaf (the default), 2 Batch, 3 Bakery. */
  tier?: number;
  kind?: number;
  direction?: number;
  feedId: Uint8Array;
  target: bigint;
  deadlineAt: bigint;
  maxLamports: bigint;
  /** Epoch kinds: the measured epoch; 0 for the others. */
  epoch?: bigint;
  /** `GlobalConfig.params_version` as read for the preview; 0 until the params change. */
  expectedParamsVersion?: number;
};

/**
 * `user_open_campaign`. The metric and SOL/USD slots default to the sponsored accounts, the question slot to the
 * marker of the kit's own question key (`questionKeyOf`, ./question.ts, at the default 300 s grid); `curveConfig`,
 * when given,
 * follows the ten slots read-only, as the graduation kind passes its pool's config.
 */
export async function openCampaignIx(
  creator: TransactionSigner,
  a: OpenArgs,
  slots: {
    metric?: Address;
    solUsd?: Address;
    curveConfig?: Address;
    question?: Address;
    grid?: number;
    /** Sprint 43: the pool-price kind's record, mint and two vaults, after the slots. */
    poolAccounts?: Address[];
  } = {},
) {
  const campaign = await P.campaignPda(a.id);
  const kind = a.kind ?? P.ReaderKind.PriceTouch;
  const direction = a.direction ?? P.Direction.Above;
  const args = encode(S.OPEN_CAMPAIGN_ARGS, {
    id: a.id,
    tier: a.tier ?? 1,
    kind,
    direction,
    feed_id: a.feedId,
    target: a.target,
    deadline_at: a.deadlineAt,
    max_lamports: a.maxLamports,
    epoch: a.epoch ?? 0n,
    expected_params_version: a.expectedParamsVersion ?? 0,
  });
  const metric = slots.metric ?? (await P.sponsoredPriceAccount(a.feedId));
  const key = questionKeyOf({ ...a, kind, direction, metric, epoch: a.epoch ?? 0n }, slots.grid ?? 300);
  const question = slots.question ?? (await P.questionPda(key));
  const accounts = [signer(creator, true), rw(await P.configPda()), rw(campaign), rw(await P.vaultPda(campaign))];
  accounts.push(rw(question), ro(metric), ro(slots.solUsd ?? P.SOL_USD_ACCOUNT));
  accounts.push(ro(P.SYSTEM_PROGRAM_ID), ...eventSlots());
  if (slots.curveConfig) accounts.push(ro(slots.curveConfig));
  for (const account of slots.poolAccounts ?? []) accounts.push(ro(account));
  return ix(accounts, data(P.IX.USER_OPEN_CAMPAIGN, args));
}

export type JoinArgs = {
  side: number;
  amount: bigint;
  minReturnBps?: number;
  expectedEntryTotal?: bigint;
  /** The Join account's index: the baker's `join_count` before this join (0 for the first). */
  joinIndex?: number;
  /** The SOL/USD slot (Sprint 27): the sponsored account unless a test passes another. */
  solUsd?: Address;
  /** The most Turbo surcharge signed (Sprint 28); 0 or left out: no Turbo. */
  maxTurboLamports?: bigint;
};

/** `user_join_campaign`. `metric` is the campaign's `metric_account`; the SOL/USD account at slot 7 since Sprint 27. */
export async function joinCampaignIx(baker: TransactionSigner, campaign: Address, metric: Address, a: JoinArgs) {
  const args = encode(S.JOIN_CAMPAIGN_ARGS, {
    side: a.side,
    amount: a.amount,
    min_return_bps: a.minReturnBps ?? 0,
    expected_entry_total: a.expectedEntryTotal ?? 0n,
    max_turbo_lamports: a.maxTurboLamports ?? 0n,
  });
  const accounts = [signer(baker, true), ro(await P.configPda()), rw(campaign), rw(await P.vaultPda(campaign))];
  accounts.push(
    rw(await P.entryPda(campaign, baker.address)),
    ro(metric),
    rw(await P.joinPda(campaign, baker.address, a.joinIndex ?? 0)),
    ro(a.solUsd ?? P.SOL_USD_ACCOUNT),
    ro(P.SYSTEM_PROGRAM_ID),
    ...eventSlots(),
  );
  return ix(accounts, data(P.IX.USER_JOIN_CAMPAIGN, args));
}

/**
 * `resolve_campaign`: no arguments. `proof` is the price kind's YES proof; the other kinds do not
 * read it, and it defaults to the metric account.
 */
export function resolveCampaignIx(campaign: Address, metric: Address, proof: Address = metric) {
  return ix([rw(campaign), ro(metric), ro(proof), ...eventSlots()], data(P.IX.RESOLVE_CAMPAIGN));
}

// --- Tampering, for the negative tests ------------------------------------------------------------

const isSigner = (role: AccountRole) => role === AccountRole.READONLY_SIGNER || role === AccountRole.WRITABLE_SIGNER;

/**
 * The same instruction with slot `index` replaced: another address, another role, or both. A slot
 * whose new role does not sign loses its signer; a signing slot given another address without a
 * `signer` stops signing (pass `signer` to keep it signing under the new address).
 */
export function withSlot(instruction: Instruction, index: number, slot: Partial<Meta>): Instruction {
  const accounts = [...(instruction.accounts ?? [])] as Meta[];
  const old = accounts[index];
  const next = { ...old, ...slot } as Meta;
  if (slot.address !== undefined && slot.address !== old.address && slot.signer === undefined) {
    delete next.signer;
    if (slot.role === undefined && isSigner(next.role)) {
      next.role = next.role === AccountRole.WRITABLE_SIGNER ? AccountRole.WRITABLE : AccountRole.READONLY;
    }
  }
  if (!isSigner(next.role)) delete next.signer;
  accounts[index] = next;
  return { ...instruction, accounts };
}

/** The same instruction with other data (for wrong lengths and unknown discriminators). */
export const withData = (instruction: Instruction, bytes: Uint8Array): Instruction => ({ ...instruction, data: bytes });
