/**
 * Purpose: the expectations of the slot matrix: what each account slot of each instruction is, and
 *          which BrotError a refused mutation gets, from the checks order of checks.rs (arguments,
 *          signer and writable flags, distinct, system and event slots, account loads, roles, rules).
 * Version: 0.0.10 (Sprint 43: `track_pool_window`'s and `close_pool_window`'s slots; 0.0.9, Sprint 29b: `escrow_release`'s slots; 0.0.8, Sprint 26: the added prizes built, the reclaim's fee vault; 0.0.7, Sprint 27: the seeder's entry and
 *          the vouchers built, `settle_entry`'s fee vault; 0.0.6, Sprint 25:
 *          the credits' grant and close, the credit's and the house's openings built; 0.0.5,
 *          Sprint 24: the opening's and the close's question slots, the creator's cancel built; 0.0.4, Sprint 23: the six
 *          section setters, the v2 sizes, the scaffold's stubs disabled with InstructionNotBuilt)
 * Sprint:  04 (lane F: slot matrix). Expectations are predictions from the contract and are checked
 *          by tests/brot/slot-matrix.test.ts at integration. The scaffold of Sprints 14–15 (2026-10-13) adds the
 *          five new instructions, disabled until their lanes, and the slot kinds of `ReferralLink` and `SealedFee`.
 */
import { CAMPAIGN, ENTRY, GLOBAL_CONFIG, JOIN } from "../tests/brot/structs";
import { REFERRAL_LINK, SEALED_FEE } from "../tests/brot/structs-14-15";
import { layoutSize } from "../tests/brot/layouts";
import { STUBS } from "../tests/brot/stubs-v5";
import { NOT_BUILT } from "../packages/sdk/src/read/constants-v5";

/** What a slot is. Only signers and writable slots are in the matrix; the rest need no kind. */
export type Kind =
  | "admin"
  | "pending"
  | "team"
  | "payer"
  | "stored"
  | "config"
  | "campaign"
  | "entry"
  | "join"
  | "vault"
  | "feeVault"
  | "referral"
  | "sealedFee"
  | "scaffold";

export type Slot = {
  kind: Kind;
  /** The account is created by the instruction: its address is a PDA it derives, never an existing account. */
  create?: boolean;
  /** `stored` only: the error when the wallet is not the stored key, or GAP when no error is named yet. */
  stored?: string;
  /** A stranger's error, or "accept" when a stranger is a valid payer (not a refusal, so no case). */
  stranger?: string;
};

/** A refusal with no named error yet: the case is listed as a gap, not run (see the report). */
export const GAP = "GAP";

const ROLE_ERROR: Partial<Record<Kind, string>> = {
  admin: "NotAdmin",
  pending: "NotPendingAdmin",
  team: "NotTeamMember",
};
export const roleError = (kind: Kind) => ROLE_ERROR[kind];

/** Account types a slot may be given in a type case (the brief's list; `System` is the stranger case). */
export const TYPES = ["Token", "Config", "Campaign", "Entry", "Join"] as const;
/** Sprints 14 and 15's accounts are sources of the alias cases only: no type case gives them to other slots yet. */
export type Source = (typeof TYPES)[number] | "Wallet" | "Vault" | "ReferralLink" | "SealedFee";

/** Data sizes: a zero-data PDA is `Vault`; the rest come from the kit's layouts. */
export const SIZE: Record<Source, number> = {
  Wallet: 0,
  Token: 165,
  Config: layoutSize(GLOBAL_CONFIG),
  Campaign: layoutSize(CAMPAIGN),
  Entry: layoutSize(ENTRY),
  Join: layoutSize(JOIN),
  Vault: 0,
  ReferralLink: layoutSize(REFERRAL_LINK),
  SealedFee: layoutSize(SEALED_FEE),
};

const C = { kind: "config" } as const;
const CAMP = { kind: "campaign" } as const;
const VAULT = { kind: "vault" } as const;
const FEE = { kind: "feeVault" } as const;
const CONFIG_ADMIN = { admin: { kind: "admin" }, config: C } as const;

/** Per instruction: the slots that sign or are writable (the others are not in the matrix). */
export const SPEC: Record<string, Record<string, Slot>> = {
  AdminInitializeConfig: {
    authority: { kind: "payer", stranger: "UpgradeAuthorityMismatch" },
    config: { ...C, create: true },
    feeVault: { ...FEE, create: true },
  },
  AdminSetTeam: CONFIG_ADMIN,
  AdminSetCreationParams: CONFIG_ADMIN,
  AdminSetFeeRecipient: CONFIG_ADMIN,
  AdminTransferAdmin: CONFIG_ADMIN,
  AdminAcceptAdmin: { newAdmin: { kind: "pending" }, config: C },
  TeamPauseEntries: { teamMember: { kind: "team" }, config: C },
  AdminResumeEntries: CONFIG_ADMIN,
  UserOpenCampaign: {
    creator: { kind: "payer", stranger: "accept" },
    config: C,
    campaign: { ...CAMP, create: true },
    vault: { ...VAULT, create: true },
    // Sprint 24: the question marker, created at the PDA of the key the program computes (section 5.9).
    question: { kind: "scaffold", create: true },
  },
  UserJoinCampaign: {
    baker: { kind: "payer", stranger: "PdaMismatch" },
    campaign: CAMP,
    vault: VAULT,
    entry: { kind: "entry", create: true },
    join: { kind: "join", create: true },
  },
  ResolveCampaign: { campaign: CAMP },
  TeamConfirmResult: { teamMember: { kind: "team" }, config: C, campaign: CAMP },
  TeamVoidCampaign: { teamMember: { kind: "team" }, config: C, campaign: CAMP },
  TeamOpenContest: { teamMember: { kind: "team" }, campaign: CAMP },
  FinalizeCampaign: { campaign: CAMP, config: C },
  SettleEntry: {
    entry: { kind: "entry" },
    campaign: CAMP,
    vault: VAULT,
    baker: { kind: "stored", stored: "WrongBaker" },
    // Sprint 27: the fee vault takes a refunded part's voucher principal.
    feeVault: FEE,
  },
  SettleCreatorShare: { campaign: CAMP, vault: VAULT, creator: { kind: "stored", stored: "WrongCreator" } },
  CollectFee: { campaign: CAMP, vault: VAULT, feeVault: FEE },
  SettlePrize: { campaign: CAMP, vault: VAULT, recipient: { kind: "stored", stored: "WrongCreator" } },
  CloseCampaign: {
    campaign: CAMP,
    vault: VAULT,
    // Sprint 24: the marker the campaign stored, compared by address first (`checks::question_of`).
    question: { kind: "stored", stored: "PdaMismatch" },
    rentPayer: { kind: "stored", stored: "RentPayerNotStored" },
    feeVault: FEE,
  },
  SweepFees: { feeVault: FEE, feeRecipient: { kind: "stored", stored: "FeeRecipientMismatch" } },
  // Sprint 16 (G-16): `join` is the first of the Join accounts after the IDL's five, the slot the tally reads and closes.
  TallyLateJoins: {
    campaign: CAMP,
    entry: { kind: "entry" },
    baker: { kind: "stored", stored: "WrongBaker" },
    join: { kind: "join" },
  },
  // The scaffold of Sprints 14–15 (2026-10-13): disabled below until each lane lands.
  UserLinkReferrer: {
    referee: { kind: "payer", stranger: "PdaMismatch" },
    referralLink: { kind: "referral", create: true },
  },
  RereadCampaign: { campaign: CAMP, config: C },
  AdminDecideContest: { admin: { kind: "admin" }, config: C, campaign: CAMP },
  SponsorJoinCampaign: {
    sponsor: { kind: "payer", stranger: "PdaMismatch" },
    campaign: CAMP,
    vault: VAULT,
    entry: { kind: "entry", create: true },
    join: { kind: "join", create: true },
    sealedFee: { kind: "sealedFee", create: true },
  },
  SettleSealedFee: {
    sealedFee: { kind: "sealedFee" },
    campaign: CAMP,
    sponsor: { kind: "stored", stored: "WrongSponsor" },
    feeVault: FEE,
  },
  // Sprint 23: the v2 config's section setters, each the admin and the config like `admin_set_creation_params`.
  AdminSetTiers: CONFIG_ADMIN,
  AdminSetSchedule: CONFIG_ADMIN,
  AdminSetLimits: CONFIG_ADMIN,
  AdminSetRoles: CONFIG_ADMIN,
  AdminSetSwitches: CONFIG_ADMIN,
  AdminSetKindParams: CONFIG_ADMIN,
  // Sprint 44: the formats section's setter (QUESTION-FORMATS-SPEC section 12), the devnet build's.
  AdminSetFormats: CONFIG_ADMIN,
  // Sprint 24: the creator's cancel; the canceller signs and is compared with the stored creator (`NotCreator`).
  CreatorCancelCampaign: { canceller: { kind: "stored", stored: "NotCreator" }, config: C, campaign: CAMP },
  // Sprint 25: the Levain credits' grant and close, and the two free openings. A first grant creates the record at the
  // PDA of the creator its arguments name (`canonical_pda`); the close loads the record by the creator it stores.
  CreditsSet: {
    authority: { kind: "payer", stranger: "NotCreditsAuthority" },
    credits: { kind: "scaffold", create: true },
  },
  CreditsClose: {
    authority: { kind: "payer" },
    credits: { kind: "scaffold" },
    rentPayer: { kind: "stored", stored: "RentPayerNotStored" },
  },
  UserOpenWithCredit: {
    // A stranger signs with the KOL's record in its slot: the record's PDA is not the stranger's.
    creator: { kind: "payer", stranger: "PdaMismatch" },
    config: C,
    credits: { kind: "scaffold" },
    campaign: { ...CAMP, create: true },
    vault: { ...VAULT, create: true },
    question: { kind: "scaffold", create: true },
  },
  HouseOpenCampaign: {
    opener: { kind: "payer", stranger: "NotHouseOpener" },
    campaign: { ...CAMP, create: true },
    vault: { ...VAULT, create: true },
    question: { kind: "scaffold", create: true },
  },
  // Sprint 27: the seeder's entry, a join; the voucher's load, at the PDA of the baker and nonce its arguments name; its
  // spend, a join that loads the voucher by the baker and nonce it stores; its reclaim, to the loader it stores.
  SeederJoinCampaign: {
    seeder: { kind: "payer", stranger: "PdaMismatch" },
    campaign: CAMP,
    vault: VAULT,
    entry: { kind: "entry", create: true },
    join: { kind: "join", create: true },
  },
  VoucherLoad: {
    loader: { kind: "payer", stranger: "NotVoucherAuthority" },
    voucher: { kind: "scaffold", create: true },
  },
  UserJoinWithVoucher: {
    baker: { kind: "payer", stranger: "PdaMismatch" },
    campaign: CAMP,
    vault: VAULT,
    entry: { kind: "entry", create: true },
    join: { kind: "join", create: true },
    voucher: { kind: "scaffold" },
    loader: { kind: "stored", stored: "VoucherMismatch" },
  },
  VoucherReclaim: {
    voucher: { kind: "scaffold" },
    loader: { kind: "stored", stored: "VoucherMismatch" },
    // Sprint 26 (spec 1.0.5): where every lamport goes once the stored loader no longer holds the role.
    feeVault: FEE,
  },
  // Sprint 26: an added prize, created at the PDA of the campaign and the signer (a stranger signing with the
  // sponsor's prize in its slot is a wrong address); its settlement, to the sponsor its PrizeSponsor stores.
  SponsorAddPrize: {
    sponsor: { kind: "payer", stranger: "PdaMismatch" },
    campaign: CAMP,
    vault: VAULT,
    prizeSponsor: { kind: "scaffold", create: true },
  },
  SettleSponsorPrize: {
    prizeSponsor: { kind: "scaffold" },
    campaign: CAMP,
    vault: VAULT,
    sponsor: { kind: "stored", stored: "PrizeSponsorMismatch" },
  },
  // Sprint 29: the USDC mint, set (since Sprint 29b, changed) by the admin, who pays the rent of the fee vault's token
  // account it creates for that mint.
  AdminSetUsdc: { admin: { kind: "admin" }, config: C, feeVaultToken: { kind: "scaffold", create: true } },
  // Sprint 29b: an escrow paid out. The escrow is a PDA the program derives (any other account is PdaMismatch), the
  // recipient's token account its ATA (any other is TokenAccountMismatch), the fee vault the program's.
  EscrowRelease: {
    escrow: { kind: "scaffold", create: true },
    recipientToken: { kind: "stored", stored: "TokenAccountMismatch" },
    feeVault: FEE,
  },
  // Sprint 43: any wallet copies a pool-price campaign's record (it pays the window's rent on the first call); the window
  // is the PDA of the campaign. The close pays the rent back to the payer the window stores.
  TrackPoolWindow: {
    payer: { kind: "payer", stranger: "accept" },
    campaign: CAMP,
    window: { kind: "scaffold", create: true },
  },
  ClosePoolWindow: {
    window: { kind: "scaffold" },
    payer: { kind: "stored", stored: "PoolWindowMismatch" },
  },
  // Sprint 30: the Fornada. Its own accounts and tickets are the scaffold's kind (their PDAs derived from their stored
  // keys); its vault a data-less PDA at its stored bump; a ticket's baker and the close's rent payer are stored keys.
  FornadaCreate: {
    opener: { kind: "payer", stranger: "NotHouseOpener" },
    fornada: { kind: "scaffold", create: true },
    fornadaVault: { kind: "scaffold", create: true },
  },
  FornadaBuyTicket: {
    baker: { kind: "payer", stranger: "PdaMismatch" },
    fornada: { kind: "scaffold" },
    fornadaVault: VAULT,
    ticket: { kind: "scaffold", create: true },
  },
  FornadaSettle: { fornada: { kind: "scaffold" }, fornadaVault: VAULT, feeVault: FEE },
  FornadaSettleTicket: {
    ticket: { kind: "scaffold" },
    fornada: { kind: "stored", stored: "FornadaTicketMismatch" },
    fornadaVault: VAULT,
    baker: { kind: "stored", stored: "FornadaTicketMismatch" },
  },
  FornadaClose: {
    fornada: { kind: "scaffold" },
    fornadaVault: VAULT,
    rentPayer: { kind: "stored", stored: "RentPayerNotStored" },
    feeVault: FEE,
  },
  // Sprint 47: the Cake's four of kind 19. Any wallet creates a Cake, at its campaign's PDA; a record and a
  // resolution write the Cake, whose PDA names its owner, writable for a pot's `seq`; a release pays the rent to the
  // payer the Cake stores.
  CakeCreate: { payer: { kind: "payer", stranger: "accept" }, cake: { kind: "scaffold", create: true } },
  CakeRecord: { cake: { kind: "scaffold" }, owner: { kind: "stored", stored: "PdaMismatch" } },
  CakeResolve: { cake: { kind: "scaffold" }, owner: { kind: "stored", stored: "PdaMismatch" } },
  CakeRelease: { cake: { kind: "scaffold" }, payer: { kind: "stored", stored: "CakeMismatch" } },
  // Sprint 49: the pot's eleven. The opening's accounts are created at the PDAs of the question's key; the joins take
  // the baker's entry and join; a prize has no account of its own (a pot keeps three places); the review's and the
  // contest's acts load the pot by the key it stores, so a stranger in its slot is no program account.
  PotOpen: {
    creator: { kind: "payer", stranger: "PdaMismatch" },
    config: C,
    pot: { kind: "scaffold", create: true },
    potVault: { ...VAULT, create: true },
    cake: { kind: "scaffold", create: true },
    question: { kind: "scaffold", create: true },
    credits: { kind: "scaffold" },
  },
  HousePotOpen: {
    opener: { kind: "payer", stranger: "NotHouseOpener" },
    pot: { kind: "scaffold", create: true },
    potVault: { ...VAULT, create: true },
    cake: { kind: "scaffold", create: true },
    question: { kind: "scaffold", create: true },
  },
  PotJoin: {
    baker: { kind: "payer", stranger: "PdaMismatch" },
    pot: { kind: "scaffold" },
    potVault: VAULT,
    potEntry: { kind: "scaffold", create: true },
    potJoin: { kind: "scaffold", create: true },
  },
  PotVoucherJoin: {
    baker: { kind: "payer", stranger: "VoucherMismatch" },
    pot: { kind: "scaffold" },
    potVault: VAULT,
    potEntry: { kind: "scaffold", create: true },
    potJoin: { kind: "scaffold", create: true },
    voucher: { kind: "scaffold" },
    loader: { kind: "stored", stored: "VoucherMismatch" },
  },
  PotAddPrize: {
    sponsor: { kind: "payer", stranger: "accept" },
    pot: { kind: "scaffold" },
    potVault: VAULT,
  },
  // The config is read-only on 63, 64, 65, 66 and 67 (Sprint 49's fix round): no writable pair to keep apart.
  TeamPotConfirm: { teamMember: { kind: "team" }, pot: { kind: "scaffold" } },
  TeamPotVoid: { teamMember: { kind: "team" }, pot: { kind: "scaffold" } },
  TeamPotOpenContest: { teamMember: { kind: "team" }, pot: { kind: "scaffold" } },
  PotReread: { pot: { kind: "scaffold" } },
  AdminPotDecide: { admin: { kind: "admin" }, pot: { kind: "scaffold" } },
  PotCreatorCancel: { canceller: { kind: "stored", stored: "NotCreator" }, config: C, pot: { kind: "scaffold" } },
  // Sprint 50: the tally, the snapshot, the payments and the close; every writable slot, none signs.
  PotTally: { pot: { kind: "scaffold" }, potEntry: { kind: "scaffold" }, baker: { kind: "scaffold" } },
  PotFinalize: { pot: { kind: "scaffold" }, config: C },
  // Sprint 52: the guess pot's recount; its one writable slot is the pot.
  PotGuessRecount: { pot: { kind: "scaffold" } },
  // Sprint 55: R3. The poster signs and must be LedgerRules' (`NotLedgerPoster`); the post writes the Cake, whose PDA names its owner;
  // the admin creates LedgerRules at its PDA.
  LedgerPost: {
    poster: { kind: "stored", stored: "NotLedgerPoster" },
    cake: { kind: "scaffold" },
    owner: { kind: "stored", stored: "PdaMismatch" },
  },
  AdminSetLedger: { admin: { kind: "admin" }, ledgerRules: { kind: "scaffold", create: true } },
  PotSettleEntry: {
    potEntry: { kind: "scaffold" },
    pot: { kind: "scaffold" },
    potVault: VAULT,
    baker: { kind: "scaffold" },
    feeVault: FEE,
  },
  PotCollectFee: { pot: { kind: "scaffold" }, potVault: VAULT, feeVault: FEE },
  PotSettleCreatorShare: { pot: { kind: "scaffold" }, potVault: VAULT, creator: { kind: "scaffold" } },
  PotSettlePrize: { pot: { kind: "scaffold" }, potVault: VAULT, recipient: { kind: "scaffold" } },
  PotSettleSponsorPrize: { pot: { kind: "scaffold" }, potVault: VAULT, sponsor: { kind: "scaffold" } },
  PotClose: {
    pot: { kind: "scaffold" },
    potVault: VAULT,
    cake: { kind: "scaffold" },
    question: { kind: "scaffold" },
    rentPayer: { kind: "scaffold" },
    feeVault: FEE,
  },
  // Sprint 23's scaffold: each stub's signers pay, its program accounts are their kinds, any other slot is the
  // scaffold's own (the new accounts and the destinations); every case is refused before any check (`DISABLED`).
  ...Object.fromEntries(STUBS.map((s) => [s.name, stubSlots(s.slots)])),
};

/** A stub's signing and writable slots as the matrix names them. */
function stubSlots(slots: readonly (readonly [string, boolean, boolean])[]): Record<string, Slot> {
  const known: Record<string, Kind> = {
    config: "config",
    campaign: "campaign",
    vault: "vault",
    entry: "entry",
    join: "join",
    feeVault: "feeVault",
  };
  return Object.fromEntries(
    slots
      .filter(([, writable, signs]) => writable || signs)
      .map(([name, , signs]): [string, Slot] => [name, { kind: signs ? "payer" : (known[name] ?? "scaffold") }]),
  );
}

/**
 * Pairs of writable slots that must hold different accounts (`checks::distinct`, DuplicateAccount):
 * each recipient against the vault, the vault against the fee vault, and the campaign's own pairs
 * the opening and the join already check.
 */
export const DISTINCT: Record<string, [string, string][]> = {
  AdminInitializeConfig: [["config", "feeVault"]],
  UserOpenCampaign: [["campaign", "vault"]],
  UserJoinCampaign: [
    ["campaign", "vault"],
    ["entry", "vault"],
    ["entry", "campaign"],
  ],
  SettleEntry: [
    ["baker", "vault"],
    // Sprint 27: the fee vault apart from every other writable slot.
    ["feeVault", "entry"],
    ["feeVault", "campaign"],
    ["feeVault", "vault"],
    ["feeVault", "baker"],
  ],
  SettleCreatorShare: [["creator", "vault"]],
  CollectFee: [["feeVault", "vault"]],
  SettlePrize: [["recipient", "vault"]],
  CloseCampaign: [
    ["rentPayer", "vault"],
    ["feeVault", "vault"],
  ],
  SweepFees: [["feeRecipient", "feeVault"]],
  // Sprint 24: the cancel checks its two writable slots differ before either is loaded.
  CreatorCancelCampaign: [["campaign", "config"]],
  // Sprint 25: the free openings keep the campaign and its vault apart, as the paid one; the close keeps the record
  // apart from its rent payer.
  UserOpenWithCredit: [
    ["campaign", "vault"],
    ["config", "credits"],
  ],
  HouseOpenCampaign: [["campaign", "vault"]],
  CreditsClose: [["credits", "rentPayer"]],
  // Sprint 27: the seeder's entry as a join; the voucher's spend as a join, its voucher and loader apart from the join's
  // slots and from each other (the loader may be the baker); the load and the reclaim keep their two slots apart.
  SeederJoinCampaign: [
    ["campaign", "vault"],
    ["entry", "vault"],
    ["entry", "campaign"],
  ],
  UserJoinWithVoucher: [
    ["campaign", "vault"],
    ["entry", "vault"],
    ["entry", "campaign"],
    ["voucher", "campaign"],
    ["voucher", "vault"],
    ["voucher", "entry"],
    ["voucher", "join"],
    ["voucher", "baker"],
    ["voucher", "loader"],
    ["loader", "campaign"],
    ["loader", "vault"],
    ["loader", "entry"],
    ["loader", "join"],
  ],
  VoucherLoad: [["loader", "voucher"]],
  // Sprint 29: the admin pays the new token account's rent, apart from it.
  AdminSetUsdc: [["admin", "feeVaultToken"]],
  // Sprint 29b: the escrow apart from the recipient's ATA and from the fee vault, which takes its rent.
  EscrowRelease: [
    ["escrow", "recipientToken"],
    ["escrow", "feeVault"],
  ],
  // Sprint 43: the track keeps the campaign apart from its window; the close keeps the window apart from its payer.
  TrackPoolWindow: [["campaign", "window"]],
  ClosePoolWindow: [["window", "payer"]],
  // Sprint 47: a record and a resolution keep the Cake apart from its owner; a release, apart from its payer.
  CakeRecord: [["cake", "owner"]],
  CakeResolve: [["cake", "owner"]],
  CakeRelease: [["cake", "payer"]],
  // Sprint 49: an opening keeps the pot, its vault, its Cake and its marker apart; a join, the pot, the vault and the
  // entry, and its join slot from the baker, the vault, the entry and the pot; a voucher's spend, its voucher and loader
  // from them and from each other; a prize, the sponsor, the pot and the vault; an act, the config and the pot.
  PotOpen: [
    ["pot", "potVault"],
    ["pot", "cake"],
    ["pot", "question"],
    ["cake", "potVault"],
    ["cake", "question"],
    ["question", "potVault"],
    ["config", "credits"],
  ],
  HousePotOpen: [
    ["pot", "potVault"],
    ["pot", "cake"],
    ["pot", "question"],
    ["cake", "potVault"],
    ["cake", "question"],
    ["question", "potVault"],
  ],
  PotJoin: [
    ["pot", "potVault"],
    ["potEntry", "potVault"],
    ["potEntry", "pot"],
    ["potJoin", "baker"],
    ["potJoin", "potVault"],
    ["potJoin", "potEntry"],
    ["potJoin", "pot"],
  ],
  PotVoucherJoin: [
    ["pot", "potVault"],
    ["potEntry", "potVault"],
    ["potEntry", "pot"],
    ["potJoin", "baker"],
    ["potJoin", "potVault"],
    ["potJoin", "potEntry"],
    ["potJoin", "pot"],
    ["voucher", "baker"],
    ["voucher", "pot"],
    ["voucher", "potVault"],
    ["voucher", "potEntry"],
    ["voucher", "potJoin"],
    ["voucher", "loader"],
    ["loader", "pot"],
    ["loader", "potVault"],
    ["loader", "potEntry"],
    ["loader", "potJoin"],
  ],
  PotAddPrize: [
    ["pot", "potVault"],
    ["sponsor", "potVault"],
    ["sponsor", "pot"],
  ],
  PotCreatorCancel: [["pot", "config"]],
  // Sprint 50: a tally keeps its pot, entry and baker apart; the snapshot, the pot and the config; a payment, the
  // wallet and the pot from the vault, and the fee vault from every other writable slot; the close, the rent payer
  // and the fee vault from the vault, and the rent payer from the pot.
  PotTally: [
    ["pot", "potEntry"],
    ["pot", "baker"],
    ["potEntry", "baker"],
  ],
  PotFinalize: [["pot", "config"]],
  PotGuessRecount: [],
  LedgerPost: [["cake", "owner"]],
  AdminSetLedger: [["admin", "ledgerRules"]],
  PotSettleEntry: [
    ["baker", "potVault"],
    ["potEntry", "pot"],
    ["potEntry", "potVault"],
    ["pot", "potVault"],
    ["feeVault", "potEntry"],
    ["feeVault", "pot"],
    ["feeVault", "potVault"],
    ["feeVault", "baker"],
  ],
  PotCollectFee: [["feeVault", "potVault"]],
  PotSettleCreatorShare: [
    ["creator", "potVault"],
    ["creator", "pot"],
  ],
  PotSettlePrize: [
    ["recipient", "potVault"],
    ["recipient", "pot"],
  ],
  PotSettleSponsorPrize: [
    ["sponsor", "potVault"],
    ["sponsor", "pot"],
  ],
  PotClose: [
    ["rentPayer", "potVault"],
    ["rentPayer", "pot"],
    ["feeVault", "potVault"],
  ],
  VoucherReclaim: [
    ["voucher", "loader"],
    ["voucher", "feeVault"],
  ],
  // Sprint 26: the add keeps the campaign, its vault and the new prize apart, and the paying sponsor from the vault
  // and the prize; the settlement keeps the prize apart from every other writable slot.
  SponsorAddPrize: [
    ["campaign", "vault"],
    ["prizeSponsor", "vault"],
    ["prizeSponsor", "campaign"],
    ["sponsor", "vault"],
    ["sponsor", "prizeSponsor"],
  ],
  SettleSponsorPrize: [
    ["campaign", "prizeSponsor"],
    ["vault", "prizeSponsor"],
    ["sponsor", "prizeSponsor"],
  ],
  // Sprint 16 (G-16): each Join slot apart from the three named writable slots, before any load.
  TallyLateJoins: [
    ["join", "campaign"],
    ["join", "entry"],
    ["join", "baker"],
  ],
  // Sprint 14, lane L14B: the re-read and the admin's decision check their two writable slots differ first.
  RereadCampaign: [["campaign", "config"]],
  AdminDecideContest: [["config", "campaign"]],
  // Lane L15 (Sprint 15): the join's own pairs, the Join slot's (`check_join_slot`), and the SealedFee slot against
  // every other writable slot (`sealed_fee_account::check_slot`); `settle_sealed_fee` keeps its SealedFee apart from
  // the campaign and from both recipients.
  SponsorJoinCampaign: [
    ["campaign", "vault"],
    ["entry", "vault"],
    ["entry", "campaign"],
    ["join", "sponsor"],
    ["join", "campaign"],
    ["join", "vault"],
    ["join", "entry"],
    ["sealedFee", "sponsor"],
    ["sealedFee", "campaign"],
    ["sealedFee", "vault"],
    ["sealedFee", "entry"],
    ["sealedFee", "join"],
  ],
  SettleSealedFee: [
    ["campaign", "sealedFee"],
    ["sponsor", "sealedFee"],
    ["feeVault", "sealedFee"],
  ],
  // Sprint 30: the Fornada keeps its account apart from its vault, and a ticket apart from both.
  FornadaCreate: [["fornada", "fornadaVault"]],
  FornadaBuyTicket: [
    ["fornada", "fornadaVault"],
    ["ticket", "fornada"],
    ["ticket", "fornadaVault"],
  ],
  FornadaSettle: [["fornadaVault", "feeVault"]],
};

/**
 * The program's own refusal where the generic rule guessed another. Each one is the program's check order
 * (owner, length, tag, address; distinct before the loads; a system-owned empty account is closed), read from
 * the instruction. Key: `instruction|category|slot|detail`, detail `Type` for a type case, `with<i>` for an alias.
 */
export const OVERRIDES: Record<string, { expect: string; why: string }> = {
  // Sprint 50: the settlement instructions read their own accounts before the generic rule's guess.
  "PotClose|alias|cake|with0": {
    expect: "CakeMismatch",
    why: "the Cake slot is another account of the call: it must be the pot's stored Cake (`CakeMismatch`), checked before the pairwise rule",
  },
  "PotClose|alias|cake|with1": {
    expect: "CakeMismatch",
    why: "the Cake slot is another account of the call: it must be the pot's stored Cake (`CakeMismatch`), checked before the pairwise rule",
  },
  "PotClose|alias|feeVault|with0": {
    expect: "PdaMismatch",
    why: "the fee vault slot is another account of the call: it must be the canonical fee vault PDA (`PdaMismatch`), checked before the pairwise rule",
  },
  "PotClose|alias|feeVault|with1": {
    expect: "PdaMismatch",
    why: "the fee vault slot is another account of the call: it must be the canonical fee vault PDA (`PdaMismatch`), checked before the pairwise rule",
  },
  "PotClose|alias|feeVault|with2": {
    expect: "PdaMismatch",
    why: "the fee vault slot is another account of the call: it must be the canonical fee vault PDA (`PdaMismatch`), checked before the pairwise rule",
  },
  "PotClose|alias|feeVault|with3": {
    expect: "PdaMismatch",
    why: "the fee vault slot is another account of the call: it must be the canonical fee vault PDA (`PdaMismatch`), checked before the pairwise rule",
  },
  "PotClose|alias|potVault|with0": {
    expect: "PdaMismatch",
    why: "the fee vault slot is another account of the call: it must be the canonical fee vault PDA (`PdaMismatch`), checked before the pairwise rule",
  },
  "PotClose|alias|question|with0": {
    expect: "PdaMismatch",
    why: "the fee vault slot is another account of the call: it must be the canonical fee vault PDA (`PdaMismatch`), checked before the pairwise rule",
  },
  "PotClose|alias|question|with1": {
    expect: "PdaMismatch",
    why: "the fee vault slot is another account of the call: it must be the canonical fee vault PDA (`PdaMismatch`), checked before the pairwise rule",
  },
  "PotClose|alias|question|with2": {
    expect: "PdaMismatch",
    why: "the fee vault slot is another account of the call: it must be the canonical fee vault PDA (`PdaMismatch`), checked before the pairwise rule",
  },
  "PotClose|alias|rentPayer|with0": {
    expect: "RentPayerNotStored",
    why: "the rent payer slot is another account of the call: it must be the payer the Pot stores (`RentPayerNotStored`)",
  },
  "PotClose|alias|rentPayer|with1": {
    expect: "RentPayerNotStored",
    why: "the rent payer slot is another account of the call: it must be the payer the Pot stores (`RentPayerNotStored`)",
  },
  "PotClose|alias|rentPayer|with2": {
    expect: "RentPayerNotStored",
    why: "the rent payer slot is another account of the call: it must be the payer the Pot stores (`RentPayerNotStored`)",
  },
  "PotClose|alias|rentPayer|with3": {
    expect: "RentPayerNotStored",
    why: "the rent payer slot is another account of the call: it must be the payer the Pot stores (`RentPayerNotStored`)",
  },
  "PotClose|stranger|cake": {
    expect: "CakeMismatch",
    why: "a stranger in the Cake slot is not the Cake the Pot stores (`CakeMismatch`)",
  },
  "PotClose|stranger|pot": {
    expect: "AlreadyClosed",
    why: "a System-owned empty account in the pot slot reads as a pot already closed, as today's `close_campaign` reads it (`AlreadyClosed`)",
  },
  "PotClose|stranger|question": {
    expect: "PdaMismatch",
    why: "a stranger in the question marker slot is not the marker PDA of the pot's question key (`PdaMismatch`)",
  },
  "PotClose|stranger|rentPayer": {
    expect: "RentPayerNotStored",
    why: "a stranger in the rent payer slot is not the payer the Pot stores (`RentPayerNotStored`)",
  },
  "PotClose|type|cake|Campaign": {
    expect: "CakeMismatch",
    why: "an account of another type in the Cake slot is not the Cake the Pot stores (`CakeMismatch`)",
  },
  "PotClose|type|cake|Config": {
    expect: "CakeMismatch",
    why: "an account of another type in the Cake slot is not the Cake the Pot stores (`CakeMismatch`)",
  },
  "PotClose|type|cake|Entry": {
    expect: "CakeMismatch",
    why: "an account of another type in the Cake slot is not the Cake the Pot stores (`CakeMismatch`)",
  },
  "PotClose|type|cake|Join": {
    expect: "CakeMismatch",
    why: "an account of another type in the Cake slot is not the Cake the Pot stores (`CakeMismatch`)",
  },
  "PotClose|type|cake|Token": {
    expect: "CakeMismatch",
    why: "an account of another type in the Cake slot is not the Cake the Pot stores (`CakeMismatch`)",
  },
  "PotClose|type|question|Campaign": {
    expect: "PdaMismatch",
    why: "an account of another type in the question marker slot is not the marker PDA (`PdaMismatch`)",
  },
  "PotClose|type|question|Config": {
    expect: "PdaMismatch",
    why: "an account of another type in the question marker slot is not the marker PDA (`PdaMismatch`)",
  },
  "PotClose|type|question|Entry": {
    expect: "PdaMismatch",
    why: "an account of another type in the question marker slot is not the marker PDA (`PdaMismatch`)",
  },
  "PotClose|type|question|Join": {
    expect: "PdaMismatch",
    why: "an account of another type in the question marker slot is not the marker PDA (`PdaMismatch`)",
  },
  "PotClose|type|question|Token": {
    expect: "PdaMismatch",
    why: "an account of another type in the question marker slot is not the marker PDA (`PdaMismatch`)",
  },
  "PotClose|type|rentPayer|Campaign": {
    expect: "RentPayerNotStored",
    why: "an account of another type in the rent payer slot is not the payer the Pot stores (`RentPayerNotStored`)",
  },
  "PotClose|type|rentPayer|Config": {
    expect: "RentPayerNotStored",
    why: "an account of another type in the rent payer slot is not the payer the Pot stores (`RentPayerNotStored`)",
  },
  "PotClose|type|rentPayer|Entry": {
    expect: "RentPayerNotStored",
    why: "an account of another type in the rent payer slot is not the payer the Pot stores (`RentPayerNotStored`)",
  },
  "PotClose|type|rentPayer|Join": {
    expect: "RentPayerNotStored",
    why: "an account of another type in the rent payer slot is not the payer the Pot stores (`RentPayerNotStored`)",
  },
  "PotClose|type|rentPayer|Token": {
    expect: "RentPayerNotStored",
    why: "an account of another type in the rent payer slot is not the payer the Pot stores (`RentPayerNotStored`)",
  },
  "PotCollectFee|alias|feeVault|with0": {
    expect: "PdaMismatch",
    why: "the fee vault or the pot's vault slot is another account of the call: each must be its own PDA (`PdaMismatch`), checked before the pairwise rule",
  },
  "PotCollectFee|alias|feeVault|with1": {
    expect: "PdaMismatch",
    why: "the fee vault or the pot's vault slot is another account of the call: each must be its own PDA (`PdaMismatch`), checked before the pairwise rule",
  },
  "PotCollectFee|alias|potVault|with0": {
    expect: "PdaMismatch",
    why: "the fee vault or the pot's vault slot is another account of the call: each must be its own PDA (`PdaMismatch`), checked before the pairwise rule",
  },
  "PotSettleCreatorShare|alias|potVault|with0": {
    expect: "PdaMismatch",
    why: "the pot's vault slot is another account of the call: it must be the vault PDA of the pot (`PdaMismatch`)",
  },
  "PotSettleCreatorShare|stranger|creator": {
    expect: "WrongCreator",
    why: "the Pot stores its creator and the program compares the slot with it (a stored-key check), before the generic rule's guess",
  },
  "PotSettleCreatorShare|type|creator|Campaign": {
    expect: "WrongCreator",
    why: "the Pot stores its creator and the program compares the slot with it (a stored-key check), before the generic rule's guess",
  },
  "PotSettleCreatorShare|type|creator|Config": {
    expect: "WrongCreator",
    why: "the Pot stores its creator and the program compares the slot with it (a stored-key check), before the generic rule's guess",
  },
  "PotSettleCreatorShare|type|creator|Entry": {
    expect: "WrongCreator",
    why: "the Pot stores its creator and the program compares the slot with it (a stored-key check), before the generic rule's guess",
  },
  "PotSettleCreatorShare|type|creator|Join": {
    expect: "WrongCreator",
    why: "the Pot stores its creator and the program compares the slot with it (a stored-key check), before the generic rule's guess",
  },
  "PotSettleCreatorShare|type|creator|Token": {
    expect: "WrongCreator",
    why: "the Pot stores its creator and the program compares the slot with it (a stored-key check), before the generic rule's guess",
  },
  "PotSettleEntry|alias|baker|with0": {
    expect: "WrongBaker",
    why: "the baker slot is another account of the call: it must be the baker the entry stores (`WrongBaker`)",
  },
  "PotSettleEntry|alias|baker|with1": {
    expect: "WrongBaker",
    why: "the baker slot is another account of the call: it must be the baker the entry stores (`WrongBaker`)",
  },
  "PotSettleEntry|stranger|baker": {
    expect: "WrongBaker",
    why: "the Pot stores the entry's baker and the program compares the slot with it (a stored-key check), before the generic rule's guess",
  },
  "PotSettleEntry|stranger|potEntry": {
    expect: "AlreadySettled",
    why: "a System-owned empty account in the entry slot reads as an entry already settled and closed (`AlreadySettled`)",
  },
  "PotSettleEntry|type|baker|Campaign": {
    expect: "WrongBaker",
    why: "the Pot stores the entry's baker and the program compares the slot with it (a stored-key check), before the generic rule's guess",
  },
  "PotSettleEntry|type|baker|Config": {
    expect: "WrongBaker",
    why: "the Pot stores the entry's baker and the program compares the slot with it (a stored-key check), before the generic rule's guess",
  },
  "PotSettleEntry|type|baker|Entry": {
    expect: "WrongBaker",
    why: "the Pot stores the entry's baker and the program compares the slot with it (a stored-key check), before the generic rule's guess",
  },
  "PotSettleEntry|type|baker|Join": {
    expect: "WrongBaker",
    why: "the Pot stores the entry's baker and the program compares the slot with it (a stored-key check), before the generic rule's guess",
  },
  "PotSettleEntry|type|baker|Token": {
    expect: "WrongBaker",
    why: "the Pot stores the entry's baker and the program compares the slot with it (a stored-key check), before the generic rule's guess",
  },
  "PotSettleEntry|type|potEntry|Entry": {
    expect: "EntryNotOnCampaign",
    why: "the entry names another pot than the one in the pot slot (`EntryNotOnCampaign`), read from the entry's stored keys before its PDA",
  },
  "PotSettleEntry|type|pot|Campaign": {
    expect: "EntryNotOnCampaign",
    why: "the entry names another pot than the one in the pot slot (`EntryNotOnCampaign`), read from the entry's stored keys before its PDA",
  },
  "PotSettleEntry|type|pot|Config": {
    expect: "EntryNotOnCampaign",
    why: "the entry names another pot than the one in the pot slot (`EntryNotOnCampaign`), read from the entry's stored keys before its PDA",
  },
  "PotSettleEntry|type|pot|Entry": {
    expect: "EntryNotOnCampaign",
    why: "the entry names another pot than the one in the pot slot (`EntryNotOnCampaign`), read from the entry's stored keys before its PDA",
  },
  "PotSettleEntry|type|pot|Join": {
    expect: "EntryNotOnCampaign",
    why: "the entry names another pot than the one in the pot slot (`EntryNotOnCampaign`), read from the entry's stored keys before its PDA",
  },
  "PotSettlePrize|alias|potVault|with0": {
    expect: "PdaMismatch",
    why: "the pot's vault slot is another account of the call: it must be the vault PDA of the pot (`PdaMismatch`)",
  },
  "PotSettlePrize|alias|recipient|with1": {
    expect: "WrongCreator",
    why: "the recipient slot is another account of the call: it must be the opener the Pot stores (`WrongCreator`)",
  },
  "PotSettlePrize|stranger|recipient": {
    expect: "WrongCreator",
    why: "the Pot stores its opener and the program compares the slot with it (a stored-key check), before the generic rule's guess",
  },
  "PotSettlePrize|type|recipient|Campaign": {
    expect: "WrongCreator",
    why: "the Pot stores its opener and the program compares the slot with it (a stored-key check), before the generic rule's guess",
  },
  "PotSettlePrize|type|recipient|Config": {
    expect: "WrongCreator",
    why: "the Pot stores its opener and the program compares the slot with it (a stored-key check), before the generic rule's guess",
  },
  "PotSettlePrize|type|recipient|Entry": {
    expect: "WrongCreator",
    why: "the Pot stores its opener and the program compares the slot with it (a stored-key check), before the generic rule's guess",
  },
  "PotSettlePrize|type|recipient|Join": {
    expect: "WrongCreator",
    why: "the Pot stores its opener and the program compares the slot with it (a stored-key check), before the generic rule's guess",
  },
  "PotSettlePrize|type|recipient|Token": {
    expect: "WrongCreator",
    why: "the Pot stores its opener and the program compares the slot with it (a stored-key check), before the generic rule's guess",
  },
  "PotSettleSponsorPrize|alias|potVault|with0": {
    expect: "PdaMismatch",
    why: "the pot's vault slot is another account of the call: it must be the vault PDA of the pot (`PdaMismatch`)",
  },
  "PotSettleSponsorPrize|alias|sponsor|with1": {
    expect: "SponsorNotInPot",
    why: "the sponsor slot is another account of the call: it must be one of the three the Pot stores (`SponsorNotInPot`)",
  },
  "PotSettleSponsorPrize|stranger|sponsor": {
    expect: "SponsorNotInPot",
    why: "a stranger in the sponsor slot holds no place in the Pot (`SponsorNotInPot`)",
  },
  "PotSettleSponsorPrize|type|sponsor|Campaign": {
    expect: "SponsorNotInPot",
    why: "an account of another type in the sponsor slot holds no place in the Pot (`SponsorNotInPot`)",
  },
  "PotSettleSponsorPrize|type|sponsor|Config": {
    expect: "SponsorNotInPot",
    why: "an account of another type in the sponsor slot holds no place in the Pot (`SponsorNotInPot`)",
  },
  "PotSettleSponsorPrize|type|sponsor|Entry": {
    expect: "SponsorNotInPot",
    why: "an account of another type in the sponsor slot holds no place in the Pot (`SponsorNotInPot`)",
  },
  "PotSettleSponsorPrize|type|sponsor|Join": {
    expect: "SponsorNotInPot",
    why: "an account of another type in the sponsor slot holds no place in the Pot (`SponsorNotInPot`)",
  },
  "PotSettleSponsorPrize|type|sponsor|Token": {
    expect: "SponsorNotInPot",
    why: "an account of another type in the sponsor slot holds no place in the Pot (`SponsorNotInPot`)",
  },
  "PotTally|stranger|baker": {
    expect: "PdaMismatch",
    why: "the baker must derive the entry's PDA (`PdaMismatch`): a stranger does not",
  },
  "PotTally|type|baker|Campaign": {
    expect: "PdaMismatch",
    why: "the baker must derive the entry's PDA (`PdaMismatch`): an account of another type does not",
  },
  "PotTally|type|baker|Config": {
    expect: "PdaMismatch",
    why: "the baker must derive the entry's PDA (`PdaMismatch`): an account of another type does not",
  },
  "PotTally|type|baker|Entry": {
    expect: "PdaMismatch",
    why: "the baker must derive the entry's PDA (`PdaMismatch`): an account of another type does not",
  },
  "PotTally|type|baker|Join": {
    expect: "PdaMismatch",
    why: "the baker must derive the entry's PDA (`PdaMismatch`): an account of another type does not",
  },
  "PotTally|type|baker|Token": {
    expect: "PdaMismatch",
    why: "the baker must derive the entry's PDA (`PdaMismatch`): an account of another type does not",
  },
  "PotTally|type|potEntry|Entry": {
    expect: "WrongTag",
    why: "a campaign's Entry in a pot entry slot carries another tag: the tag is the first refusal (`WrongTag`)",
  },
  // Sprint 49: a pot's join loads an entry the program owns (owner, length, tag) before it creates one.
  "PotJoin|type|potEntry|Config": {
    expect: "WrongLength",
    why: "an entry the program owns is loaded: length, then tag",
  },
  "PotJoin|type|potEntry|Campaign": {
    expect: "WrongLength",
    why: "an entry the program owns is loaded: length, then tag",
  },
  "PotJoin|type|potEntry|Join": { expect: "WrongLength", why: "an entry the program owns is loaded: length, then tag" },
  "PotJoin|type|potEntry|Entry": { expect: "WrongTag", why: "an entry the program owns is loaded: length, then tag" },
  "PotVoucherJoin|type|potEntry|Config": {
    expect: "WrongLength",
    why: "an entry the program owns is loaded: length, then tag",
  },
  "PotVoucherJoin|type|potEntry|Campaign": {
    expect: "WrongLength",
    why: "an entry the program owns is loaded: length, then tag",
  },
  "PotVoucherJoin|type|potEntry|Join": {
    expect: "WrongLength",
    why: "an entry the program owns is loaded: length, then tag",
  },
  "PotVoucherJoin|type|potEntry|Entry": {
    expect: "WrongTag",
    why: "an entry the program owns is loaded: length, then tag",
  },
  // A credit opening reads its record before anything is created: an account the program does not own is no credit.
  "PotOpen|stranger|credits": { expect: "NoCredit", why: "no record the program owns" },
  "PotOpen|type|credits|Token": { expect: "NoCredit", why: "no record the program owns" },
  "PotOpen|alias|credits|with0": {
    expect: "NoCredit",
    why: "the aliased account is not a record the program owns yet",
  },
  "PotOpen|alias|credits|with2": {
    expect: "NoCredit",
    why: "the aliased account is not a record the program owns yet",
  },
  "PotOpen|alias|credits|with3": {
    expect: "NoCredit",
    why: "the aliased account is not a record the program owns yet",
  },
  "PotOpen|alias|credits|with4": {
    expect: "NoCredit",
    why: "the aliased account is not a record the program owns yet",
  },
  "PotOpen|alias|credits|with5": {
    expect: "NoCredit",
    why: "the aliased account is not a record the program owns yet",
  },
  "AdminSetLedger|stranger|admin": {
    expect: "NotAdmin",
    why: "the admin pays LedgerRules' rent, so its slot is writable; a stranger signing is not the admin (Sprint 55)",
  },
  "AdminSetLedger|alias|ledgerRules|with0": {
    expect: "PdaMismatch",
    why: "the admin's address in the rules slot is not the ledger_rules PDA, which is checked before the pair (Sprint 55)",
  },
  "AdminSetUsdc|stranger|admin": {
    expect: "NotAdmin",
    why: "the admin pays the token account rent, so its slot is writable; a stranger signing is not the admin (Sprint 29)",
  },
  "TrackPoolWindow|type|window|Config": {
    expect: "WrongLength",
    why: "an account the program owns in the window's slot is loaded (owner, length, tag, then the PDA); Sprint 43",
  },
  "TrackPoolWindow|type|window|Campaign": {
    expect: "WrongLength",
    why: "an account the program owns in the window's slot is loaded (owner, length, tag, then the PDA); Sprint 43",
  },
  "TrackPoolWindow|type|window|Entry": {
    expect: "WrongLength",
    why: "an account the program owns in the window's slot is loaded (owner, length, tag, then the PDA); Sprint 43",
  },
  "TrackPoolWindow|type|window|Join": {
    expect: "WrongLength",
    why: "an account the program owns in the window's slot is loaded (owner, length, tag, then the PDA); Sprint 43",
  },
  "UserJoinCampaign|type|entry|Config": {
    expect: "WrongLength",
    why: "length is checked before the PDA (owner, length, tag, PDA)",
  },
  "UserJoinCampaign|type|entry|Campaign": { expect: "WrongLength", why: "length is checked before the PDA" },
  "UserJoinCampaign|type|entry|Join": { expect: "WrongLength", why: "a Join is 160 bytes, not an Entry's 192" },
  "TeamConfirmResult|alias|campaign|with1": {
    expect: "DuplicateAccount",
    why: "distinct from the config runs before the load",
  },
  "TeamVoidCampaign|alias|campaign|with1": {
    expect: "DuplicateAccount",
    why: "distinct from the config runs before the load",
  },
  "FinalizeCampaign|alias|config|with0": {
    expect: "DuplicateAccount",
    why: "distinct before either account is borrowed (no runtime borrow error)",
  },
  "SettleEntry|stranger|entry": { expect: "AlreadySettled", why: "a system-owned empty account is a closed Entry" },
  "UserJoinCampaign|alias|join|with0": {
    expect: "DuplicateAccount",
    why: "checks::distinct against the slot the join must differ from, before any load",
  },
  "UserJoinCampaign|alias|join|with2": {
    expect: "DuplicateAccount",
    why: "checks::distinct against the slot the join must differ from, before any load",
  },
  "UserJoinCampaign|alias|join|with3": {
    expect: "DuplicateAccount",
    why: "checks::distinct against the slot the join must differ from, before any load",
  },
  "UserJoinCampaign|alias|join|with4": {
    expect: "DuplicateAccount",
    why: "checks::distinct against the slot the join must differ from, before any load",
  },
  "TallyLateJoins|stranger|baker": {
    expect: "PdaMismatch",
    why: "tally derives the Entry's address from the baker before comparing the stored key",
  },
  "TallyLateJoins|type|baker|Token": { expect: "PdaMismatch", why: "as above" },
  "TallyLateJoins|type|baker|Config": { expect: "PdaMismatch", why: "as above" },
  "TallyLateJoins|type|baker|Campaign": { expect: "PdaMismatch", why: "as above" },
  "TallyLateJoins|type|baker|Entry": { expect: "PdaMismatch", why: "as above" },
  "TallyLateJoins|type|baker|Join": { expect: "PdaMismatch", why: "as above" },
  "TallyLateJoins|alias|entry|with0": {
    expect: "DuplicateAccount",
    why: "distinct from the campaign precedes the loads",
  },
  "TallyLateJoins|alias|baker|with0": {
    expect: "DuplicateAccount",
    why: "distinct from the campaign precedes the loads",
  },
  "TallyLateJoins|alias|baker|with1": { expect: "DuplicateAccount", why: "distinct from the entry precedes the loads" },
  "SettleEntry|type|campaign|Config": {
    expect: "EntryNotOnCampaign",
    why: "stored_keys compares the entry's campaign before the campaign's length (by design)",
  },
  "SettleEntry|type|campaign|Entry": { expect: "EntryNotOnCampaign", why: "as above" },
  "SettleEntry|type|campaign|Join": { expect: "EntryNotOnCampaign", why: "as above" },
  "SettleEntry|alias|campaign|with0": {
    expect: "DuplicateAccount",
    why: "the entry is the earlier slot; distinct checks the pair",
  },
  "SettleEntry|alias|vault|with0": {
    expect: "DuplicateAccount",
    why: "distinct from the entry precedes the vault's address",
  },
  "SettleEntry|alias|vault|with1": {
    expect: "DuplicateAccount",
    why: "distinct from the campaign precedes the vault's address",
  },
  "CollectFee|alias|feeVault|with1": {
    expect: "PdaMismatch",
    why: "the vault is the program's, the fee vault's address is not",
  },
  "SettlePrize|alias|recipient|with1": {
    expect: "WrongCreator",
    why: "the recipient must be the stored creator before any distinct",
  },
  "CloseCampaign|stranger|campaign": { expect: "AlreadyClosed", why: "a system-owned empty campaign is a closed one" },
  "CloseCampaign|alias|rentPayer|with1": {
    expect: "RentPayerNotStored",
    why: "the stored rent payer is checked before distinct",
  },
  "CloseCampaign|alias|feeVault|with1": {
    expect: "PdaMismatch",
    why: "the fee vault's address is checked before distinct",
  },
  "CloseCampaign|alias|feeVault|with2": {
    expect: "PdaMismatch",
    why: "the marker is the program's, so the fee vault's owner passes and its address does not (Sprint 24)",
  },
  "SweepFees|alias|feeRecipient|with1": {
    expect: "FeeRecipientMismatch",
    why: "the stored fee recipient is checked before distinct",
  },
  // Lane L15 (Sprint 15): an Entry or a SealedFee the program owns is loaded (owner, length, tag, PDA) before any
  // creation; a system-owned empty SealedFee was closed by an earlier settle; a campaign the program owns is compared
  // with the SealedFee's stored one before it is loaded.
  "SponsorJoinCampaign|type|entry|Config": { expect: "WrongLength", why: "length is checked before the PDA" },
  "SponsorJoinCampaign|type|entry|Campaign": { expect: "WrongLength", why: "length is checked before the PDA" },
  "SponsorJoinCampaign|type|entry|Join": { expect: "WrongLength", why: "a Join is 160 bytes, not an Entry's 192" },
  "SponsorJoinCampaign|type|sealedFee|Config": { expect: "WrongLength", why: "an owned SealedFee is loaded first" },
  "SponsorJoinCampaign|type|sealedFee|Campaign": { expect: "WrongLength", why: "an owned SealedFee is loaded first" },
  "SponsorJoinCampaign|type|sealedFee|Entry": { expect: "WrongLength", why: "an owned SealedFee is loaded first" },
  "SponsorJoinCampaign|type|sealedFee|Join": { expect: "WrongLength", why: "an owned SealedFee is loaded first" },
  "SettleSealedFee|stranger|sealedFee": {
    expect: "AlreadySettled",
    why: "a system-owned empty account is a SealedFee an earlier call closed",
  },
  "SettleSealedFee|type|campaign|Config": {
    expect: "SealedFeeMismatch",
    why: "the SealedFee's stored campaign is compared before the campaign's length (as settle_entry)",
  },
  "SettleSealedFee|type|campaign|Entry": { expect: "SealedFeeMismatch", why: "as above" },
  "SettleSealedFee|type|campaign|Join": { expect: "SealedFeeMismatch", why: "as above" },
  // Sprint 25: an account the program does not own in the credit opening's record slot is no record (`NoCredit`, the
  // whitelist's gate, `checks::credit_record_exists`), before any byte of it is read.
  "UserOpenWithCredit|stranger|credits": { expect: "NoCredit", why: "a system-owned empty account is no record" },
  "UserOpenWithCredit|type|credits|Token": { expect: "NoCredit", why: "a token account is not the program's" },
  "UserOpenWithCredit|alias|credits|with0": { expect: "NoCredit", why: "the creator's wallet is not the program's" },
  // Sprint 27: SeederJoinCampaign loads its Entry and checks its Join slot as the user's join does.
  "SeederJoinCampaign|type|entry|Config": { expect: "WrongLength", why: "length is checked before the PDA" },
  "SeederJoinCampaign|type|entry|Campaign": { expect: "WrongLength", why: "length is checked before the PDA" },
  "SeederJoinCampaign|type|entry|Join": { expect: "WrongLength", why: "length is checked before the PDA" },
  "SeederJoinCampaign|alias|join|with0": { expect: "DuplicateAccount", why: "check_join_slot before any load" },
  "SeederJoinCampaign|alias|join|with2": { expect: "DuplicateAccount", why: "check_join_slot before any load" },
  "SeederJoinCampaign|alias|join|with3": { expect: "DuplicateAccount", why: "check_join_slot before any load" },
  "SeederJoinCampaign|alias|join|with4": { expect: "DuplicateAccount", why: "check_join_slot before any load" },
  // Sprint 27: UserJoinWithVoucher loads its Entry and checks its Join slot as the user's join does.
  "UserJoinWithVoucher|type|entry|Config": { expect: "WrongLength", why: "length is checked before the PDA" },
  "UserJoinWithVoucher|type|entry|Campaign": { expect: "WrongLength", why: "length is checked before the PDA" },
  "UserJoinWithVoucher|type|entry|Join": { expect: "WrongLength", why: "length is checked before the PDA" },
  "UserJoinWithVoucher|alias|join|with0": { expect: "DuplicateAccount", why: "check_join_slot before any load" },
  "UserJoinWithVoucher|alias|join|with2": { expect: "DuplicateAccount", why: "check_join_slot before any load" },
  "UserJoinWithVoucher|alias|join|with3": { expect: "DuplicateAccount", why: "check_join_slot before any load" },
  "UserJoinWithVoucher|alias|join|with4": { expect: "DuplicateAccount", why: "check_join_slot before any load" },
  // The voucher is loaded by the baker it stores, before the baker's Entry: a stranger signing is not that baker.
  "UserJoinWithVoucher|stranger|baker": {
    expect: "VoucherMismatch",
    why: "the voucher's stored baker, before the Entry",
  },
  // Sprint 26: a system-owned empty PrizeSponsor was closed by an earlier settlement; a campaign the program owns is
  // compared with the prize's stored one before it is loaded (as settle_sealed_fee).
  "SettleSponsorPrize|stranger|prizeSponsor": {
    expect: "AlreadySettled",
    why: "a system-owned empty account is a PrizeSponsor an earlier call closed",
  },
  "SettleSponsorPrize|type|campaign|Config": {
    expect: "PrizeSponsorMismatch",
    why: "the prize's stored campaign is compared before the campaign's length (as settle_sealed_fee)",
  },
  "SettleSponsorPrize|type|campaign|Entry": { expect: "PrizeSponsorMismatch", why: "as above" },
  // Sprint 30: the Fornada's vault and the fee vault are owned by the program, so an account of the program in either
  // slot is a wrong address; a system-owned empty ticket or Fornada was closed by an earlier call.
  "FornadaSettle|alias|fornadaVault|with0": { expect: "PdaMismatch", why: "the vault is checked at its stored bump" },
  "FornadaSettle|alias|feeVault|with0": { expect: "PdaMismatch", why: "the fee vault's canonical address" },
  "FornadaSettle|alias|feeVault|with1": {
    expect: "PdaMismatch",
    why: "the fee vault's address is checked before the two vaults are compared",
  },
  "FornadaSettleTicket|stranger|ticket": {
    expect: "AlreadySettled",
    why: "a system-owned empty account is a ticket an earlier settlement closed",
  },
  "FornadaSettleTicket|alias|fornadaVault|with0": {
    expect: "DuplicateAccount",
    why: "the vault is kept apart from the ticket before the Fornada is loaded",
  },
  "FornadaSettleTicket|alias|fornadaVault|with1": { expect: "PdaMismatch", why: "the vault at its stored bump" },
  "FornadaClose|stranger|fornada": {
    expect: "AlreadyClosed",
    why: "a system-owned empty account is a Fornada an earlier close closed",
  },
  "FornadaClose|alias|fornadaVault|with0": { expect: "PdaMismatch", why: "the vault at its stored bump" },
  "FornadaClose|alias|feeVault|with0": { expect: "PdaMismatch", why: "the fee vault's canonical address" },
  "SettleSponsorPrize|type|campaign|Join": { expect: "PrizeSponsorMismatch", why: "as above" },
};

export const overrideOf = (key: string, generic: string) => OVERRIDES[key]?.expect ?? generic;

/**
 * Instructions disabled by decision (2026-10-09), and the stubs of the scaffold of Sprints 14–15 (2026-10-13): every
 * case is refused with the one error. The baseline is refused too, so the matrix checks that the refusal moves no
 * lamport. One entry per line: each lane deletes its own when it lands.
 */
export const DISABLED: Record<string, string> = {
  // Sprint 23's scaffold: its stubs until their sprints, which remove their names from the SDK's `NOT_BUILT`.
  ...Object.fromEntries(NOT_BUILT.map((name) => [name, "InstructionNotBuilt"])),
};

/** The source type of a slot's current account, as a type case or an alias sees it. */
export function typeOf(slot: Slot): Source {
  if (slot.kind === "vault" || slot.kind === "feeVault") return "Vault";
  if (slot.kind === "config") return "Config";
  if (slot.kind === "campaign") return "Campaign";
  if (slot.kind === "entry") return "Entry";
  if (slot.kind === "join") return "Join";
  if (slot.kind === "referral") return "ReferralLink";
  if (slot.kind === "sealedFee") return "SealedFee";
  return "Wallet";
}

/**
 * The error when the account of `src` sits in the writable slot `slot` (the slot's own address is
 * not used: the account is not the one the slot expects). Order: signer, then the account loads.
 */
export function swapError(slot: Slot, src: Source): string {
  if (slot.kind === "payer" || slot.kind === "admin" || slot.kind === "team" || slot.kind === "pending") {
    return "MissingSignature"; // a program account or a token account has no key to sign
  }
  if (slot.kind === "stored") return slot.stored ?? GAP;
  if (slot.create) return "PdaMismatch"; // a created slot names a PDA; any other address fails it
  if (src === "Wallet" || src === "Token") return "WrongOwner";
  if (slot.kind === "vault" || slot.kind === "feeVault") return "PdaMismatch";
  return SIZE[src] !== SIZE[typeOf(slot)] ? "WrongLength" : "WrongTag";
}

/** A stranger in the slot: a fresh System-owned account (or a fresh signer when the slot signs). */
export function strangerError(slot: Slot): string {
  if (slot.kind === "payer") return slot.stranger ?? "accept";
  if (slot.kind === "stored") return slot.stored ?? GAP;
  if (slot.create) return "PdaMismatch";
  return "WrongOwner";
}
