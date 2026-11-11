/**
 * Purpose: the builders of keeper v5's new steps (Sprint 31; spec 1.0 §4.1, §4.2), injected at start rather than
 *          imported where they are used, so a test can inject its own and a step whose builder is absent is off (never
 *          planned into a transaction, named as off at start and in /healthz). Since Sprint 33 the SDK's builders are
 *          wired: `settle_sponsor_prize` (Sprint 26), `voucher_reclaim` with the reclaim's config and fee-vault
 *          accounts (Sprints 26 and 27), `settle_entry` with its fee-vault account (Sprint 27), and
 *          `house_open_campaign` (Sprint 25) through an adapter: the keeper names the opener by address and passes the
 *          config's question grid, the builder takes a signer, so the adapter builds with a no-op signer and leaves the
 *          opener's slot a plain signer account, which the keeper's own key (the house opener's, its fee payer) signs.
 *          Every builder takes only addresses the plan read from the chain (a stored sponsor, a voucher's stored
 *          loader), never one the keeper chooses.
 * Version: 0.1.0 (Sprint 33: the four SDK builders wired; 0.0.1, Sprint 31: injected, none present)
 * Sprint:  31 (keeper v5); 33 (the wiring)
 *
 * The rule (the orchestrator's, 2026-10-25): the P sprint that lands an instruction lands its SDK builder in `tx/`; the
 * O lane's sprint active then (31, 32 or 33) wires it into `SDK_V5_BUILDERS` below.
 */
import { createNoopSigner, type Address, type Instruction } from "@solana/kit";
import { buildHouseOpenCampaign, buildSettleEntry, buildSettleSponsorPrize, buildVoucherReclaim } from "@brot/sdk/tx";

export type SponsorPrizeStep = { campaign: Address; sponsor: Address };
export type VoucherReclaimStep = { voucher: Address; loader: Address };
export type SettleEntryStep = { campaign: Address; baker: Address };
/** A house opening's arguments (`house_open_campaign`), signed by the house opener (`opener`). */
export type HouseOpening = {
  opener: Address;
  id: bigint;
  kind: number;
  direction: number;
  feedId: Uint8Array;
  metricAccount: Address;
  target: bigint;
  deadlineAt: bigint;
  epoch: bigint;
  expectedParamsVersion: number;
  /** The config's `question_deadline_grid_secs`, which the question marker's address is derived on (Sprint 33). */
  questionGridSecs?: number;
};

export type V5Builders = {
  settleSponsorPrize?: (s: SponsorPrizeStep) => Promise<Instruction>;
  voucherReclaim?: (s: VoucherReclaimStep) => Promise<Instruction>;
  /** `settle_entry` with its fee-vault account; absent: the SDK's current `buildSettleEntry`. */
  settleEntry?: (s: SettleEntryStep) => Promise<Instruction>;
  houseOpenCampaign?: (o: HouseOpening) => Promise<Instruction>;
};

/** `ix` with every account a plain `{ address, role }`: a role's signer slot is signed by the keeper's own key. */
const withoutSigners = (ix: Instruction): Instruction => ({
  ...ix,
  accounts: (ix.accounts ?? []).map(({ address, role }) => ({ address, role })),
});

/**
 * `house_open_campaign` from the keeper's `HouseOpening`: built with a no-op signer for `opener` (nothing is signed
 * here), its signer object dropped, so the transaction's only signer for that address is the keeper's key pair, which
 * must be the house opener's (the house unit's key). A `DbcGraduated` house opening needs its pool's config, which the
 * schedule does not carry: the SDK's builder refuses it, and the cycle logs the error.
 */
export async function houseOpenAdapter(o: HouseOpening): Promise<Instruction> {
  const ix = await buildHouseOpenCampaign({
    opener: createNoopSigner(o.opener),
    args: {
      ...{ id: o.id, kind: o.kind, direction: o.direction, feedId: o.feedId, target: o.target },
      ...{ deadlineAt: o.deadlineAt, epoch: o.epoch, expectedParamsVersion: o.expectedParamsVersion },
    },
    metricAccount: o.metricAccount,
    questionGridSecs: o.questionGridSecs,
  });
  return withoutSigners(ix);
}

/** The builders the SDK offers (Sprint 33: all four). */
export const SDK_V5_BUILDERS: V5Builders = {
  settleSponsorPrize: buildSettleSponsorPrize,
  voucherReclaim: buildVoucherReclaim,
  settleEntry: buildSettleEntry,
  houseOpenCampaign: houseOpenAdapter,
};

const NAMES: readonly [keyof V5Builders, string][] = [
  ["settleSponsorPrize", "settle_sponsor_prize"],
  ["voucherReclaim", "voucher_reclaim"],
  ["settleEntry", "settle_entry's fee-vault account"],
  ["houseOpenCampaign", "house_open_campaign"],
];

/** The v5 steps that are off, by the instruction's name. */
export const stepsOff = (b: V5Builders): string[] =>
  NAMES.filter(([key]) => b[key] === undefined).map(([, name]) => name);
