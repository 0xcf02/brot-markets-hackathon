/**
 * Purpose: the creation box's sentence from the draft (moved from preview.ts, Sprint 43): the fields `sentenceOf`
 *          writes from, with `null` for each field not filled in yet, so the box shows its gaps; a curve named by its
 *          token, and a pool-average campaign's token and target per token in its pool's quote, once its pool is read.
 * Version: 0.1.1 (a burn's mint named by its ticker, as a pool average's token)
 * Sprint:  19 (site: open a campaign); the sixth kind's site; 43
 */
import { ReaderKind } from "@brot/sdk/read";

import { poolPriceWithUnit, type PoolUnit } from "../campaigns/pool-unit";
import { sentenceParts, type SentenceInput } from "../campaigns/sentence";
import { curveTarget } from "./account-check";
import type { BoxCheck } from "./check";
import { accountOf, parseTarget, type Draft } from "./draft";
import { templateOf } from "./kinds";
import type { KnownName } from "./names";
import type { SlotRead } from "./preview-parts";
import { poolTargetOf } from "./pool-target";
import type { BoxWorld } from "./reads";
import { isFeedKind } from "../campaign-page/proof";

export type PreviewInputs = {
  draft: Draft;
  check: BoxCheck | null;
  world: BoxWorld | null;
  slot: SlotRead;
  names: readonly KnownName[];
  wallet: string | null;
  /** A curve's name once the box has read its token (curve-names.tsx); "Token (…7Dny)" until then. */
  curveName?: string | null;
  /** Sprint 43: a pool-average campaign's unit and its token's name, once its pool is read. */
  poolUnit?: PoolUnit | null;
  tokenName?: string | null;
};

/** "0.002 SOL per token". */
export const perToken = (raw: bigint, unit: PoolUnit) => `${poolPriceWithUnit(raw, unit)} per token`;

/** The sentence's fields from the draft, with `null` for each field not filled in yet. */
export function sentenceInput(a: PreviewInputs): SentenceInput {
  const { draft, world } = a;
  const t = templateOf(draft.kind);
  const exponent = isFeedKind(draft.kind) ? (a.check?.priceExponent ?? null) : 0;
  const unit = draft.kind === "average" ? (a.poolUnit ?? null) : null;
  const raw =
    draft.kind === "curve"
      ? curveTarget(a.slot)
      : draft.kind === "average"
        ? unit && poolTargetOf(draft.target, unit, draft.direction)
        : parseTarget(t.unit, draft.target, exponent);
  const feed = world?.feeds.find((f) => f.hex === draft.feedHex);
  const directed = isFeedKind(draft.kind) || draft.kind === "average";
  return {
    kind: ReaderKind[t.readerKind],
    direction: directed && draft.direction === "below" ? "Below" : "Above",
    feedIdHex: isFeedKind(draft.kind) ? draft.feedHex : null,
    target: raw === null ? null : raw.toString(),
    priceExponent: exponent,
    metricAccount: isFeedKind(draft.kind) ? (feed?.address ?? null) : accountOf(draft),
    epoch: t.epoch ? draft.epoch.trim() || null : undefined,
    accountName:
      draft.kind === "curve"
        ? (a.curveName ?? null)
        : draft.kind === "average" || draft.kind === "burn"
          ? (a.tokenName ?? null)
          : undefined,
    poolUnit: unit ?? undefined,
  };
}

export const partsOf = (a: PreviewInputs) => sentenceParts(sentenceInput(a));
