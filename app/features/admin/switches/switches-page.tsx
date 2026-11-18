/**
 * Purpose: the team panel's switches page (/admin/switches; Sprint 33; V5-PROGRAM-SPEC 1.0.5 §6.1; Ronaldo,
 *          2026-10-26): the kinds and the features of `admin_set_switches` as the config holds them now, each shown on
 *          or off with what it stops and what it never stops (a switched-off feature refuses only its new uses:
 *          settlement, `settle_sponsor_prize`, `voucher_reclaim` and `credits_close` never read a switch, and a grant
 *          of zeros passes CREDITS off, so a KOL's credits can always be taken back), and the house kinds (changed with
 *          the limits, shown here read-only). A change is the whole new pair, prepared for the admin: a Squads
 *          proposal on mainnet, the admin's own wallet elsewhere (ops/act-panel.tsx). Only the named bits are set
 *          (`LimitOutOfRange` refuses any other). Since Sprint 37 (lane s37c's fix round) the change goes through the
 *          command's own planner (switch-panel.ts): FORNADA, CO_CREATOR and the gated kinds cannot be turned on here,
 *          and the config is read again right before the proposal is built.
 * Version: 0.2.2 (Sprint 44's fix round: a toggle for the kinds the planner names, 0 to 8, kind 6 marked retired,
 *          any other live bit listed read-only; the cluster by the SDK's one mapper; 0.2.0, Sprint 37 lane s37c: the
 *          shared planner and its guards)
 * Sprint:  33 (the team panel for v5); 37 (lane s37c); 44
 */
"use client";

import { useState } from "react";
import { createNoopSigner, address } from "@solana/kit";
import { FEATURES, ReaderKind, RETIRED_KINDS, type GlobalConfig } from "@brot/sdk/read";

import { Card } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { Toggle } from "../discord/form-bits";
import { ActPanel } from "../ops/act-panel";
import { SITE_CLUSTER } from "@/lib/config";
import { readConfig, useConfig } from "../ops/use-config";
import { buildPanelFlip, panelPlan } from "./switch-panel";
import { FEATURE_NAMES, KIND_NAMES, kindsWithoutToggle, panelMayTurnOn } from "./switch-plan";

/** What each feature stops when off, and what it never stops (spec §6.1). */
export const FEATURE_TEXT: Record<keyof typeof FEATURES, { stops: string; never: string }> = {
  sponsor: { stops: "new added prizes (sponsor_add_prize)", never: "settling the prizes already added" },
  seeder: { stops: "new seeder entries", never: "settling the seeder entries already made" },
  turbo: { stops: "the Turbo on new joins", never: "paying or refunding the Turbo already joined" },
  voucher: {
    stops: "loading vouchers and joining with one",
    never: "reclaiming an expired voucher, settling its entry",
  },
  credits: {
    stops: "granting credits and opening with one",
    never: "a grant of zeros (taking credits back), credits_close",
  },
  house: { stops: "opening house campaigns", never: "settling or cancelling the house campaigns already open" },
  usdc: { stops: "the second currency (V1, not in the MVP)", never: "anything in SOL" },
  coCreator: { stops: "two creator-share recipients (V1)", never: "the creator's own share" },
  fornada: { stops: "the Fornada (V1)", never: "anything of the MVP" },
};
// The kinds the planner names (switch-plan.ts), 0 to 8, with a toggle; any other bit on is listed read-only below.
const NAMED = new Set<number>(Object.values(KIND_NAMES));
const KINDS = Object.entries(ReaderKind).filter(([, v]) => typeof v === "number" && NAMED.has(v)) as [string, number][];
const MAINNET = SITE_CLUSTER === "mainnet";
/** The planner's name of a feature key (`coCreator` is `co-creator`) and of a kind's number. */
const featureName = (k: keyof typeof FEATURES) =>
  Object.keys(FEATURE_NAMES).find((n) => FEATURE_NAMES[n] === FEATURES[k])!;
const kindName = (kind: number) => Object.keys(KIND_NAMES).find((n) => KIND_NAMES[n] === kind)!;

export function SwitchesPage() {
  const { read } = useConfig();
  if (read.state !== "ok")
    return read.state === "failed" ? (
      <Notice tone="danger">The config could not be read: {read.why}</Notice>
    ) : (
      <p className="text-sm text-muted">Reading the config…</p>
    );
  return <SwitchesForm config={read.config} />;
}

function SwitchesForm({ config }: { config: GlobalConfig }) {
  const now = config.switches;
  const [kinds, setKinds] = useState(now.kindsEnabled);
  const [features, setFeatures] = useState(now.featuresEnabled);
  const wanted = { kindsEnabled: kinds, featuresEnabled: features };
  const { problem } = panelPlan(config, wanted, MAINNET);
  const chain = { usdcMint: config.usdcMint, mainnet: MAINNET };
  // A switch that is off and that no tool turns on without a founders' gate stays off here (switch-plan.ts).
  const locked = (name: string, isOn: boolean) => !isOn && !panelMayTurnOn(name, chain);
  const flip = (value: number, bit: number) => value ^ bit;
  return (
    <div className="space-y-5">
      <Card as="section" aria-labelledby="sw-features" className="space-y-3 p-4">
        <h2 id="sw-features" className="panel-head">
          Features
        </h2>
        {(Object.keys(FEATURES) as (keyof typeof FEATURES)[]).map((k) => (
          <div key={k} className="flex flex-wrap items-start justify-between gap-2 border-t border-line pt-2">
            <div className="text-sm">
              <strong>{k.toUpperCase()}</strong> {(now.featuresEnabled & FEATURES[k]) !== 0 ? "on" : "off"} now
              <div className="text-xs text-muted">
                Off stops {FEATURE_TEXT[k].stops}; it never stops {FEATURE_TEXT[k].never}.
              </div>
            </div>
            <Toggle
              id={`feature-${k}`}
              label="Wanted on"
              checked={(features & FEATURES[k]) !== 0}
              disabled={locked(featureName(k), (now.featuresEnabled & FEATURES[k]) !== 0)}
              onChange={() => setFeatures(flip(features, FEATURES[k]))}
            />
          </div>
        ))}
      </Card>
      <Card as="section" aria-labelledby="sw-kinds" className="space-y-3 p-4">
        <h2 id="sw-kinds" className="panel-head">
          Kinds <span className="hint">off stops new openings of the kind, never what is open</span>
        </h2>
        {KINDS.map(([name, kind]) => (
          <div key={name} className="flex items-center justify-between gap-2 border-t border-line pt-2 text-sm">
            <span>
              {name} {(now.kindsEnabled & (1 << kind)) !== 0 ? "on" : "off"} now
              {RETIRED_KINDS.includes(kind) ? (
                <span className="text-xs text-dim"> · retired: no build opens it</span>
              ) : null}
              {(config.limits.houseKinds & (1 << kind)) !== 0 ? (
                <span className="text-xs text-dim"> · a house kind</span>
              ) : null}
            </span>
            <Toggle
              id={`kind-${name}`}
              label="Wanted on"
              checked={(kinds & (1 << kind)) !== 0}
              disabled={locked(kindName(kind), (now.kindsEnabled & (1 << kind)) !== 0)}
              onChange={() => setKinds(flip(kinds, 1 << kind))}
            />
          </div>
        ))}
        {kindsWithoutToggle(now.kindsEnabled).length > 0 ? (
          <p className="border-t border-line pt-2 text-sm" data-testid="unnamed-kinds">
            Also on, changed by script only (no toggle here): {kindsWithoutToggle(now.kindsEnabled).join(", ")}
          </p>
        ) : null}
      </Card>
      <ActPanel
        act="adminSetter"
        config={config}
        label="set the switches"
        blocked={problem}
        build={(signer) =>
          buildPanelFlip({
            ...{ admin: createNoopSigner(address(signer)), seen: now, wanted, mainnet: MAINNET },
            read: readConfig,
          })
        }
      />
    </div>
  );
}
