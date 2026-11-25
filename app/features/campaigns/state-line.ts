/**
 * Purpose: a card's line for its state (Sprint 12: "the states of the card"), from the read API's fields: the chip
 *          (contested apart from in review, L-04), and one line after entries close: when entries closed, the result read
 *          and when the review ends, the paused payout of a contest, the result and whether payouts are still waiting,
 *          or the void. Brot's service pays by itself, at no set time, so no line promises a time (founder, 2026-10-10).
 *          Since 2026-11-13 a YES or NO the program settled as a refund (`settle_mode` OneSided: one side only, or a
 *          losing side too small for the fees; Refund: nobody entered) is "Refunded", never "Paid".
 * Version: 0.2.1 (Sprint 49: kind 19's answers by name from the item's `cake`; 0.2.0, 2026-11-13: the refunded chip)
 * Sprint:  12 (site: my entries and campaign states)
 */
import { formatUtc } from "@brot/sdk/read";

import { CAKE_COPY } from "@/features/cake/copy";
import { itemCakeOf } from "@/features/cake/naming";

import type { Campaign } from "../../lib/api-client";

export type CardChip = "open" | "closed" | "in_review" | "contested" | "final" | "paid" | "refunded" | "void";

export const CARD_STATE = {
  closed: (at: string) => `Entries closed · deadline ${at}`,
  review: (result: string, at: string) => `Result read: ${result} · review ends ${at}`,
  contested: "Contested · payout paused",
  paid: (result: string, waiting: boolean) => `Result: ${result} · ${waiting ? "waiting for payout" : "paid out"}`,
  refunded: (result: string, empty: boolean, waiting: boolean) =>
    `Result: ${result} · ${empty ? "nobody entered" : "every entry refunded"}${waiting ? " · waiting for payout" : ""}`,
  void: (waiting: boolean) => `Voided · every entry gets its full amount back${waiting ? " · waiting for payout" : ""}`,
} as const;

/**
 * Sprint 47: a kind 19 card never says YES or NO. Sprint 49: it names its answers from the API's `cake` when the
 * item carries one, and neutrally otherwise.
 */
const resultWord = (outcome: string, kind?: string, cake?: Campaign["cake"], deadline_at?: string | null) => {
  const named = kind === undefined ? null : itemCakeOf({ kind, cake, deadline_at })?.names;
  const names = kind === "CakeAnswer" ? (named ?? CAKE_COPY.neutral) : { yes: "YES", no: "NO" };
  return outcome === "Yes" ? names.yes : outcome === "No" ? names.no : "voided";
};

type ChipFields = Pick<Campaign, "state" | "status" | "settle_mode">;

/** A YES or NO settled as a refund: OneSided (one side only, or too small a losing side) or Refund (nobody entered). */
export const refundedMode = (c: Pick<Campaign, "state" | "settle_mode">): boolean =>
  c.state === "paid" && (c.settle_mode === "OneSided" || c.settle_mode === "Refund");

/**
 * The chip: contested apart from in review (L-04), "Refunded" for a YES or NO settled as a refund (2026-11-13), and
 * "Result final" for a paid campaign whose payouts still wait (3a).
 */
export const chipOf = (c: ChipFields): CardChip =>
  c.state === "in_review" && c.status === "Contested"
    ? "contested"
    : refundedMode(c)
      ? "refunded"
      : c.state === "paid" && c.status === "Settling"
        ? "final"
        : c.state;

/** The card's state line; `null` while the campaign is open. */
export function stateLine(
  c: Pick<Campaign, "state" | "status" | "settle_mode" | "outcome" | "deadline_at" | "review_ends_at"> & {
    kind?: string;
    cake?: Campaign["cake"];
  },
): string | null {
  const at = (value: string | null) => (value === null ? "—" : formatUtc(BigInt(value)));
  switch (chipOf(c)) {
    case "open":
      return null;
    case "closed":
      return CARD_STATE.closed(at(c.deadline_at));
    case "in_review":
      return CARD_STATE.review(resultWord(c.outcome, c.kind, c.cake, c.deadline_at), at(c.review_ends_at));
    case "contested":
      return CARD_STATE.contested;
    case "final":
    case "paid":
      return CARD_STATE.paid(resultWord(c.outcome, c.kind, c.cake, c.deadline_at), c.status === "Settling");
    case "refunded":
      return CARD_STATE.refunded(resultWord(c.outcome, c.kind, c.cake, c.deadline_at), c.settle_mode === "Refund", c.status === "Settling");
    case "void":
      return CARD_STATE.void(c.status === "Settling");
  }
}
