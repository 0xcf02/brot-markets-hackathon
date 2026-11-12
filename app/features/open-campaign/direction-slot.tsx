/**
 * Purpose: the direction of a price or a pool-average campaign in the creation box (moved from details-section.tsx,
 *          Sprint 43): "reaches or goes above" or "falls to or below", the program's `Direction`.
 * Version: 0.1.0
 * Sprint:  19 (site: open a campaign); 43
 */
"use client";

import { Segmented } from "@/components/ui/segmented";
import { SLOTS } from "./copy";
import type { Draft } from "./draft";

export function DirectionSlot({ value, onChange }: { value: Draft["direction"]; onChange: (v: Draft["direction"]) => void }) {
  return (
    <div className="space-y-1.5">
      <span className="block text-xs font-medium text-muted">{SLOTS.direction}</span>
      <Segmented
        wide
        label={SLOTS.direction}
        value={value}
        onChange={(v) => onChange(v === "below" ? "below" : "above")}
        items={[
          { id: "above", label: SLOTS.above },
          { id: "below", label: SLOTS.below },
        ]}
      />
    </div>
  );
}
