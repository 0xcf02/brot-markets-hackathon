/**
 * Purpose: the campaign's sentence for kinds 9 and 10 (QUESTION-FORMATS-SPEC 1.0.2 sections 3.3, 6.0 and 14; the SDK
 *          catalogue's `clockSlot`, `clockEpoch` and `stakeShare` templates): "The network reaches slot N", "Epoch N
 *          starts" (kind 9, by the sysvar its metric account names) and "Validator V holds at least P% of the stake in
 *          epoch E" (kind 10: YES at exactly the target, so "at least", never "pass"). Called by ./sentence.ts for
 *          those kinds; also the measured epoch's words both files share, and what kind 9 counts.
 * Version: 0.2.0 (Sprint 47: kind 19, its Cake's sentence)
 * Sprint:  46 (lane qw); 47
 *
 * [PROP] Every sentence here is this lane's proposal for the founders. A page shows one only for a campaign of its
 * kind, which the program opens only while the kind's switch is on (bits 9 and 10 are off on devnet).
 */
import { ReaderKind, sysvarAt } from "@brot/sdk/read";

import { CAKE_COPY } from "@/features/cake/copy";

import type { SentenceInput, SentencePart } from "./sentence";

/** What a kind 9 campaign counts, by its metric account: the Clock's slots or the EpochSchedule's epochs. */
export const clockCounts = (metricAccount: string | null): "slot" | "epoch" | null => {
  const on = metricAccount ? sysvarAt(metricAccount) : null;
  return on === "Clock" ? "slot" : on === "EpochSchedule" ? "epoch" : null;
};

/** Bps as a percent, exact, without trailing zeros: 300n → "3", 325n → "3.25", 1n → "0.01". */
export function percentOfBps(bps: bigint): string {
  const sign = bps < 0n ? "-" : "";
  const size = bps < 0n ? -bps : bps;
  const cents = (size % 100n).toString().padStart(2, "0").replace(/0+$/, "");
  return `${sign}${size / 100n}${cents ? `.${cents}` : ""}`;
}

const grouped = (value: bigint) => value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/** "epoch 812", or "its measured epoch" where the caller does not have it (the list's cards). */
export function epochOf(input: SentenceInput): SentencePart[] {
  if (input.epoch === undefined) return ["its measured epoch"];
  return ["epoch ", { slot: "epoch", value: input.epoch }];
}

/** The two kinds' labels, beside today's in ./sentence.ts's `KIND_LABEL`. */
export const QUESTION_KIND_LABEL: Record<string, string> = {
  ClockAtLeast: "Clock",
  StakeShareAtLeast: "Stake share",
  CakeAnswer: CAKE_COPY.kind,
  DammV2FeesAtLeast: "Pool fees",
  AmmLockedLpAtLeast: "Locked LP",
  ClmmFeesAtLeast: "Pool fees",
  DbcGraduatedWithin: "Fast graduation",
  PepperGraduated: "Graduation",
  KaminoVaultFeesAtLeast: "Vault fees",
  HubBurnedAtLeast: "Buyback burn",
};

/** Lamports as SOL, exact to the lamport and without trailing zeros: 17,000,000,000n → "17", 17,500,000,000n → "17.5". */
const sol = (lamports: bigint) => {
  const cents = (lamports % 1_000_000_000n).toString().padStart(9, "0").replace(/0+$/, "");
  return `${lamports / 1_000_000_000n}${cents ? `.${cents}` : ""} SOL`;
};

/** The sentence of a house demonstration by its kind; `null` for any other kind. Never "market", "bet" or "devnet". */
function counterParts(
  input: SentenceInput,
  account: SentencePart,
  target: (format: (value: bigint) => string) => SentencePart,
): SentencePart[] | null {
  switch (input.kind) {
    case ReaderKind[ReaderKind.DammV2FeesAtLeast]:
      return ["The pool ", account, " books at least ", target(sol), " in protocol fees"];
    case ReaderKind[ReaderKind.AmmLockedLpAtLeast]:
      return ["The pool ", account, " has at least ", target(grouped), " LP units locked"];
    case ReaderKind[ReaderKind.ClmmFeesAtLeast]:
      return ["The pool ", account, " collects at least ", target(sol), " in fees"];
    case ReaderKind[ReaderKind.DbcGraduatedWithin]:
      return [
        "The launch curve ",
        account,
        " completes within ",
        target((v) => `${grouped(v)} seconds`),
        " of its launch",
      ];
    case ReaderKind[ReaderKind.PepperGraduated]:
      return ["The pepper_curve token ", account, " graduates"];
    case ReaderKind[ReaderKind.KaminoVaultFeesAtLeast]:
      return ["The vault ", account, " charges at least ", target(grouped), " in performance fees"];
    case ReaderKind[ReaderKind.HubBurnedAtLeast]:
      return ["The buyback burns at least ", target(grouped), " tokens"];
    default:
      return null;
  }
}

/** Template v1's parts for kinds 9 and 10; `null` for any other kind, or a Clock campaign on no Clock sysvar. */
export function questionParts(input: SentenceInput, account: SentencePart): SentencePart[] | null {
  const raw = input.target === null ? null : BigInt(input.target);
  const target = (format: (value: bigint) => string): SentencePart => ({
    slot: "target",
    value: raw === null ? null : format(raw),
  });
  if (input.kind === ReaderKind[ReaderKind.ClockAtLeast]) {
    const counts = clockCounts(input.metricAccount);
    if (counts === "slot") return ["The network reaches slot ", target(grouped)];
    if (counts === "epoch") return ["Epoch ", target((v) => v.toString()), " starts"];
    return null;
  }
  if (input.kind === ReaderKind[ReaderKind.StakeShareAtLeast])
    return ["Validator ", account, " holds at least ", target(percentOfBps), "% of the stake in ", ...epochOf(input)];
  // Sprint 55 [PROP]: the house demonstrations of kinds 11 to 15, 17 and 18, each by its one counter.
  const counted = counterParts(input, account, target);
  if (counted !== null) return counted;
  // Sprint 47: kind 19's sentence is its Cake's (@/features/cake/view.ts), passed as `accountName` once read.
  if (input.kind === ReaderKind[ReaderKind.CakeAnswer])
    return [{ slot: "target", value: input.accountName ?? CAKE_COPY.unread }];
  return null;
}
