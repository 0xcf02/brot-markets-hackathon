/**
 * Purpose: the builders of keeper v5's new steps (Sprint 31; spec 1.0 §4.1, §4.2), injected at start rather than
 *          imported, since each instruction is still a stub the program refuses (`InstructionNotBuilt`) until its sprint
 *          lands it with its SDK builder in `@brot/sdk/tx`: `settle_sponsor_prize` (Sprint 26), `voucher_reclaim` and
 *          `settle_entry`'s new fee-vault account (Sprint 27), `house_open_campaign` (Sprint 25). A step whose builder is
 *          absent is off: never planned into a transaction, and named as off at start and in /healthz. `settle_entry`
 *          keeps the SDK's current builder until its fee-vault builder is injected. Every builder takes only addresses
 *          the plan read from the chain (a stored sponsor, a voucher's stored loader), never one the keeper chooses.
 * Version: 0.0.1
 * Sprint:  31 (keeper v5)
 *
 * The rule (the orchestrator's, 2026-10-25): the P sprint that lands an instruction lands its SDK builder in `tx/`; the
 * O lane's sprint active then (31, 32 or 33) wires it into `SDK_V5_BUILDERS` below.
 */
import type { Address, Instruction } from "@solana/kit";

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
};

export type V5Builders = {
  settleSponsorPrize?: (s: SponsorPrizeStep) => Promise<Instruction>;
  voucherReclaim?: (s: VoucherReclaimStep) => Promise<Instruction>;
  /** `settle_entry` with its fee-vault account; absent: the SDK's current `buildSettleEntry`. */
  settleEntry?: (s: SettleEntryStep) => Promise<Instruction>;
  houseOpenCampaign?: (o: HouseOpening) => Promise<Instruction>;
};

/** The builders the SDK offers today: none of the four yet (their instructions are stubs). */
export const SDK_V5_BUILDERS: V5Builders = {};

const NAMES: readonly [keyof V5Builders, string][] = [
  ["settleSponsorPrize", "settle_sponsor_prize"],
  ["voucherReclaim", "voucher_reclaim"],
  ["settleEntry", "settle_entry's fee-vault account"],
  ["houseOpenCampaign", "house_open_campaign"],
];

/** The v5 steps that are off, by the instruction's name. */
export const stepsOff = (b: V5Builders): string[] =>
  NAMES.filter(([key]) => b[key] === undefined).map(([, name]) => name);
