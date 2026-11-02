/**
 * Purpose: one KOL's acts on the KOLs page (Sprint 33): the level-up package for `credits_set` (prefilled from the
 *          ledger's Levain package when the goals reached one, editable, the whole package stated), the removal as a
 *          zeroing, then `credits_close` once the record has expired; and taking it off the whitelist (a team-signed
 *          record). Each on-chain act is built from the record read just before (kols/grant.ts) and signed by the
 *          credits authority's wallet, or prepared as a Squads proposal on mainnet (ops/act-panel.tsx). A KOL with no
 *          suggestion starts at level 1's package, the Levain's joining one (Sprint 36, lane s36f1).
 * Version: 0.2.0 (Sprint 36: level 1's package, the default; 0.1.0, Sprint 33)
 * Sprint:  33 (the team panel for v5); 36
 */
"use client";

import { useState } from "react";
import { readChainTime, type GlobalConfig } from "@brot/sdk/read";

import { Button } from "@/components/ui/button";
import { Field, Select, TextInput } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { rpc } from "@/lib/rpc";
import { ActPanel } from "../ops/act-panel";
import { when } from "../ops/frame";
import { ledgerNote, useLedger } from "../ops/use-ledger";
import { buildClose, buildGrant, grantRefusal, LEVEL_PACKAGES, startingPackage, waitNote, type Package } from "./grant";

/** `opensAt`: a KOL just put on the whitelist, when its grant opens (the record plus 10 minutes); null otherwise. */
export type KolView = {
  id: string;
  wallet: string;
  onList: boolean;
  opensAt: number | null;
  suggested: Package | null;
};

export function KolActs({ kol, config }: { kol: KolView; config: GlobalConfig }) {
  // Level 1's package for a KOL joining the Levain (5 Loaf + 1 Batch), unless the ledger's goals reached a higher one.
  const [pkg, setPkg] = useState<Package>(startingPackage(kol.suggested));
  const ledger = useLedger();
  const note = ledgerNote(ledger.state);
  const n = (k: keyof Package) => (e: { target: { value: string } }) => setPkg({ ...pkg, [k]: Number(e.target.value) });
  return (
    <div className="space-y-4 border-t border-line pt-3">
      <div className="grid grid-cols-2 gap-2 min-[760px]:grid-cols-4">
        <Field label="Level">
          {({ id }) => (
            <Select
              id={id}
              value={pkg.level}
              onChange={(e) =>
                setPkg(LEVEL_PACKAGES[Number(e.target.value)] ?? { ...pkg, level: Number(e.target.value) })
              }
            >
              {[1, 2, 3].map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {(["loaf", "batch", "bakery"] as const).map((k) => (
          <Field key={k} label={k[0]!.toUpperCase() + k.slice(1)}>
            {({ id }) => <TextInput id={id} inputMode="numeric" value={pkg[k]} onChange={n(k)} />}
          </Field>
        ))}
      </div>
      {kol.suggested ? (
        <p className="m-0 text-xs text-muted">Prefilled from the Levain goals: level {kol.suggested.level} reached.</p>
      ) : null}
      {kol.opensAt !== null ? <Notice tone="info">{waitNote(when(kol.opensAt))}</Notice> : null}
      <ActPanel
        act="credits"
        config={config}
        label={`grant level ${pkg.level}`}
        blocked={grantRefusal(kol.onList, pkg, kol.opensAt === null ? null : when(kol.opensAt))}
        build={(signer) => buildGrant(rpc, signer, kol.wallet, pkg)}
      />
      <ActPanel
        act="credits"
        config={config}
        label="zero the credits (removal)"
        build={(signer) => buildGrant(rpc, signer, kol.wallet, "zero")}
      />
      <ActPanel
        act="credits"
        config={config}
        label="close the expired record"
        build={async (signer) => buildClose(rpc, signer, kol.wallet, (await readChainTime(rpc)).unixTimestamp)}
      />
      {kol.onList ? (
        <div className="space-y-2">
          <Button
            small
            variant="secondary"
            disabled={ledger.state.step === "busy"}
            onClick={() => ledger.record("levain", "kol.remove", kol.id, { reason: "contract" })}
          >
            Take {kol.id} off the whitelist (signed record)
          </Button>
          {note ? <Notice tone={note.tone}>{note.text}</Notice> : null}
        </div>
      ) : null}
    </div>
  );
}
