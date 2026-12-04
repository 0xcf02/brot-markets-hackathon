/**
 * Purpose: the types of a sealed entry's A-3 preparation (./prepare-sealed.ts): the debit that leaves the sponsor's wallet and what
 *          the preparation returns at each stage (the check, the simulation, ready).
 * Version: 0.0.1 (moved out of ./prepare-sealed.ts in Sprint 56, no change: the file was past 199 lines)
 * Sprint:  15 (lane L15); 56
 */
import type { Transaction } from "@solana/kit";

import type { SealedEntryCheck } from "../read/validate/sealed-entry";
import type { ReadyMessage, Simulation } from "./simulate";
import type { MessageSummary } from "./summary";

export type CheckedSealedEntry = Extract<SealedEntryCheck, { ok: true }>;

/** What leaves the sponsor's wallet: the charge now and at most, the rents (back at settlement), the network fee. */
export type SealedEntryDebit = {
  payment: bigint;
  maxPayment: bigint;
  rents: bigint;
  networkFee: bigint;
  total: bigint;
  maxTotal: bigint;
};

export type PreparedSealedEntry =
  | { ok: false; stage: "check"; check: Extract<SealedEntryCheck, { ok: false }> }
  | { ok: false; stage: "simulation"; check: CheckedSealedEntry; simulation: Simulation; summary: MessageSummary }
  | {
      ok: true;
      stage: "ready";
      check: CheckedSealedEntry;
      /** The entry total the sealed entry is signed against: save it before signing, pass it back on a retry. */
      expectedEntryTotal: bigint;
      /** The creation rules' version it is signed under: the split and the floor the summary shows. */
      expectedParamsVersion: number;
      minReturnBps: number;
      maxLamports: bigint;
      message: ReadyMessage;
      /** The compiled, unsigned transaction: exactly the bytes `summary` describes. */
      transaction: Transaction;
      simulation: Simulation;
      summary: MessageSummary;
      /** The rents are at most these: an address someone funded in advance needs less. */
      debit: SealedEntryDebit;
    };
