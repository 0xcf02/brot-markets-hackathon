/**
 * Purpose: the types of an opening's A-3 preparation (./prepare-open.ts): what a creator chooses, and what the
 *          preparation returns at each stage (the check, the payer's USDC funds, the simulation, ready).
 * Version: 0.0.1 (moved out of ./prepare-open.ts when Sprint 37b added the currency, the co-creator and `funds`)
 * Sprint:  05 (SDK); 37b
 */
import type { Address, Transaction } from "@solana/kit";

import type { Currency, Direction, ReaderKind, Tier } from "../read/constants";
import type { OpeningDebit } from "../read/quote";
import type { OpenCampaignCheck } from "../read/validate/open-campaign";
import type { CoCreatorChoice, FundsShort, UsdcDebit } from "./prepare-open-v1";
import type { ReadyMessage, Simulation } from "./simulate";
import type { MessageSummary } from "./summary";

/** What a creator chooses; the price, the fees, the share and the template are the tier's and the program's. */
export type OpeningChoice = {
  kind: ReaderKind;
  direction?: Direction;
  feedId?: Uint8Array | string;
  target: bigint;
  deadlineAt: bigint;
  epoch?: bigint;
  /** The account the kind reads; derived for the price kind. */
  metricAccount?: Address;
  /** The tier paid at its exact price; `Tier.None` stops at the check (`TierUnknown`), a team key before it. */
  tier: Tier;
  /** Sprint 37b: the campaign's currency, SOL unless set (USDC needs the USDC switch and the config's mint). */
  currency?: Currency;
  /** Sprint 37b: a co-creator who signs too (the CO_CREATOR switch), with its part of the creator share. */
  coCreator?: CoCreatorChoice;
};

type CheckedOpening = Extract<OpenCampaignCheck, { ok: true }>;

export type PreparedOpening =
  | { ok: false; stage: "check"; id: bigint; check: Extract<OpenCampaignCheck, { ok: false }> }
  /** Sprint 37b: the creator's USDC account cannot pay the tier (absent, frozen, another mint, short). */
  | { ok: false; stage: "funds"; id: bigint; check: CheckedOpening; funds: FundsShort }
  | {
      ok: false;
      stage: "simulation";
      id: bigint;
      check: CheckedOpening;
      simulation: Simulation;
      summary: MessageSummary;
    }
  | {
      ok: true;
      stage: "ready";
      /** Save it before signing; a retry must reuse it. */
      id: bigint;
      check: CheckedOpening;
      /** The signed bound: lamports for SOL, units for USDC. */
      maxLamports: bigint;
      message: ReadyMessage;
      /** The compiled, unsigned transaction: exactly the bytes `summary` describes. */
      transaction: Transaction;
      simulation: Simulation;
      summary: MessageSummary;
      debit: OpeningDebit & { usdc?: UsdcDebit };
    };
