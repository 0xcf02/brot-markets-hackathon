/**
 * Purpose: the small pieces the approved prototype's cards, rows and slides share (ui/parts.js): the kind tile with its
 *          letter on the kind's colour ($, B, L, P, V, G), the kind's label, and the state chip with its dot and words,
 *          never colour alone. The chip's words are the app's own (components/ui/state-chip.tsx, Sprint 12).
 * Version: 0.1.2 (Sprint 46: K for the Clock, S for a stake share; 0.1.1, the sixth kind, G for a launch curve)
 * Sprint:  10 (campaign list), in the UI overhaul; the sixth kind's site; 46
 */
import { cx } from "@/components/ui/cx";
import type { KindName } from "@/features/campaign-page/proof";
import type { Card } from "./model";
import { kindName } from "./readings";
import { CAKE_COPY } from "@/features/cake/copy";
import { QUESTION_CARD } from "@/features/campaign-page/question-kind-facts";
import type { CardChip } from "./state-line";

export const KINDS: Record<KindName, { label: string; long: string; tile: string }> = {
  price: { label: "Price", long: "Price of a large asset", tile: "$" },
  burn: { label: "Supply burn", long: "Token supply burned", tile: "B" },
  lock: { label: "Locked liquidity", long: "Liquidity locked on Meteora", tile: "L" },
  pool: { label: "Stake pool", long: "Size of a stake pool", tile: "P" },
  stake: { label: "Validator stake", long: "Stake on a validator", tile: "V" },
  curve: { label: "Graduation", long: "A Meteora launch curve fills", tile: "G" },
  checkins: { label: "Check-ins", long: "People who check in at an event", tile: "C" },
  average: { label: "Pool average", long: "A token's average price in its own pool", tile: "A" },
  close: { label: "Closing price", long: "A price at the deadline", tile: "T" },
  // Sprint 46 [PROP]: kinds 9 and 10, shown only on their campaigns (opened only while their switches are on).
  clock: { label: "Clock", long: "The network reaches a slot or an epoch", tile: "K" },
  "stake-share": { label: "Stake share", long: "A validator's share of the stake", tile: "S" },
  // Sprint 47 [PROP]: kind 19, shown only on its campaigns (opened only while bit 19 is on).
  cake: { label: CAKE_COPY.kind, long: CAKE_COPY.kindLong, tile: CAKE_COPY.tile },
  // Sprint 55 [PROP]: kinds 11 to 15, 17 and 18, shown only on their campaigns (opened only while their bits are on).
  ...QUESTION_CARD,
};

/** The kind's label; since Sprint 49 a kind 19 card with the API's `cake` is named by its format. */
export const kindLabel = (card: Pick<Card, "kind" | "cake">): string =>
  card.cake?.kindName ?? KINDS[kindName(card)].label;

export function KindTile({ kind, small, className }: { kind: KindName; small?: boolean; className?: string }) {
  return (
    <span className={cx("kind-tile", small && "sm", `kind-${kind}`, className)} aria-hidden="true">
      {KINDS[kind].tile}
    </span>
  );
}

export const KindTileOf = ({ card, small }: { card: Pick<Card, "kind">; small?: boolean }) => (
  <KindTile kind={kindName(card)} small={small} />
);

const CHIP: Record<CardChip, { cls: string; label: string }> = {
  open: { cls: "state-open", label: "Open" },
  closed: { cls: "state-closed", label: "Closed" },
  in_review: { cls: "state-review", label: "In review" },
  contested: { cls: "state-contest", label: "Contested" },
  final: { cls: "state-paid", label: "Result final" },
  paid: { cls: "state-paid", label: "Paid" },
  refunded: { cls: "state-closed", label: "Refunded" },
  void: { cls: "state-void", label: "Void" },
};

export function CardChipView({ chip }: { chip: CardChip }) {
  return <span className={cx("chip state", CHIP[chip].cls)}>{CHIP[chip].label}</span>;
}
