/**
 * Purpose: the creation box's co-creator (path B; Sprint 37b): a switch to open with a co-creator, its wallet, and its
 *          part of the creator share in bps (7,000 by default, 0 to 10,000), with the split said in words. Shown only
 *          while the CO_CREATORS switch is on; never for a Levain credit's opening here ([PROP]).
 * Version: 0.0.1
 * Sprint:  37b (the co-creator opening, switched off)
 */
"use client";

import { isAddress } from "@solana/kit";
import type { GlobalConfig } from "@brot/sdk/read";

import type { Draft } from "@/features/open-campaign/draft";
import { coCreatorsOn } from "@/features/usdc/switches";
import { bpsOf, DEFAULT_KOL_BPS, splitText } from "./co-draft";
import { CO_FIELDS } from "./copy-co-creator";

export function CoCreatorFields({
  draft,
  setDraft,
  config,
}: {
  draft: Draft;
  setDraft: (change: (d: Draft) => Draft) => void;
  config: GlobalConfig | null;
}) {
  if (!coCreatorsOn(config) || draft.credit) return null;
  const co = draft.coCreator;
  const set = (next: Draft["coCreator"]) => setDraft((d) => ({ ...d, coCreator: next }));
  const bps = co ? bpsOf(co.bps) : null;
  const parts = bps !== null ? splitText(bps) : null;
  return (
    <fieldset className="space-y-2 text-sm" data-testid="co-creator-fields">
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={co !== null}
          onChange={(e) => set(e.target.checked ? { address: "", bps: String(DEFAULT_KOL_BPS) } : null)}
        />
        <span>{CO_FIELDS.toggle}</span>
      </label>
      <p className="m-0 text-xs text-muted">{CO_FIELDS.toggleNote}</p>
      {co ? (
        <>
          <label className="block">
            <span className="block text-xs text-muted">{CO_FIELDS.address}</span>
            <input
              className="input w-full font-mono"
              value={co.address}
              onChange={(e) => set({ ...co, address: e.target.value })}
            />
          </label>
          {co.address.trim() !== "" && !isAddress(co.address.trim()) ? (
            <p className="m-0 text-xs text-error">{CO_FIELDS.badAddress}</p>
          ) : null}
          <label className="block">
            <span className="block text-xs text-muted">{CO_FIELDS.bps}</span>
            <input
              className="input w-32 tabular-nums"
              inputMode="numeric"
              value={co.bps}
              onChange={(e) => set({ ...co, bps: e.target.value })}
            />
          </label>
          <p className={parts ? "m-0 text-xs" : "m-0 text-xs text-error"}>
            {parts ? CO_FIELDS.split(parts.kol, parts.project) : CO_FIELDS.badBps}
          </p>
        </>
      ) : null}
    </fieldset>
  );
}
