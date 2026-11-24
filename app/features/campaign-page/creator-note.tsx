/**
 * Purpose: the creator notice in a campaign page's header (BR-26), moved out of ./campaign-header.tsx in Sprint 47: on
 *          every kind but a price, a closing price and the Clock, who opened the campaign and, when that wallet has an
 *          entry, on which sides, each side by the name the page gives it (YES and NO, or on kind 19 its two answers'
 *          names, @/features/cake/answer-names.tsx). Kind 19's lead says only that the opener may hold either answer
 *          [PROP]: whether it can move the number is the Cake's source's, which the manipulable sentence names.
 * Version: 0.1.0
 * Sprint:  11 (site: campaign page and entry; the notice); 47 (moved here, the answers' names)
 */
"use client";

import { TriangleAlert } from "lucide-react";
import type { Entry } from "@brot/sdk/read";

import { useSideName } from "@/features/cake/answer-names";
import { CAKE_COPY } from "@/features/cake/copy";
import { figure, type Money } from "@/features/usdc/money";
import { CREATOR_NOTICE, creatorHasEntry } from "./copy";
import type { KindName } from "./proof";

export function CreatorNote(props: { kind: KindName; entry: Entry | null; money: Money; demo?: boolean }) {
  const { kind, entry, money } = props;
  const sideName = useSideName();
  if (kind === "price" || kind === "close" || kind === "clock") return null;
  // Sprint 47's fix round (coordinator L1): a house demonstration's opener cannot join it, so no creator lead.
  if (props.demo) return null;
  const sides = entry
    ? [
        entry.amountYes > 0n && `${sideName("yes")} ${figure(entry.amountYes, money)} ${money}`,
        entry.amountNo > 0n && `${sideName("no")} ${figure(entry.amountNo, money)} ${money}`,
      ]
        .filter(Boolean)
        .join(" and ")
    : "";
  return (
    <div role="note" className="cp-creator mt-3">
      <TriangleAlert className="size-4" aria-hidden="true" />
      <p>
        <b>{kind === "cake" ? CAKE_COPY.creator : CREATOR_NOTICE}</b>
        {sides ? ` ${creatorHasEntry(sides)}` : null}
      </p>
    </div>
  );
}
