/**
 * Purpose: the team panel's roles page (/admin/roles; Sprint 33; V5-PROGRAM-SPEC 1.0.5 §10, "each key one power"): the
 *          credits authority, the house opener and the voucher authority as the config names them now, the admin and
 *          the team's count (the only team key cannot open a house campaign), and a change of the three prepared for
 *          the admin (`admin_set_roles`; a Squads proposal on mainnet), refused here before it is built when two roles
 *          share a key, a role is a team key or the admin, or the admin is a team key (`RoleOverlap`, ops/roles.ts). An
 *          empty field names no one. On mainnet the credits are the multisig's only (§5.2, Ronaldo 2026-10-26): the
 *          page names no credits authority there and keeps that field empty [PROP].
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5)
 */
"use client";

import { useState } from "react";
import { address, createNoopSigner, isAddress } from "@solana/kit";
import type { GlobalConfig } from "@brot/sdk/read";
import { buildSetRoles } from "@brot/sdk/tx";

import { Card } from "@/components/ui/card";
import { Field, TextInput } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { CLUSTER, SITE_CLUSTER } from "@/lib/config";
import { ActPanel } from "../ops/act-panel";
import { Short } from "../ops/frame";
import { clusterOf, roleOverlap, ZERO } from "../ops/roles";
import { useConfig } from "../ops/use-config";

type Roles = { creditsAuthority: string; houseOpener: string; voucherAuthority: string };
const LABELS: Record<keyof Roles, string> = {
  creditsAuthority: "Credits authority",
  houseOpener: "House opener",
  voucherAuthority: "Voucher authority",
};
const shown = (a: string) => (a === ZERO ? "" : a);

export function RolesPage() {
  const { read } = useConfig();
  const mainnet = clusterOf(CLUSTER) === "mainnet";
  if (read.state !== "ok")
    return read.state === "failed" ? (
      <Notice tone="danger">The config could not be read: {read.why}</Notice>
    ) : (
      <p className="text-sm text-muted">Reading the config…</p>
    );
  return <RolesForm config={read.config} mainnet={mainnet} />;
}

function RolesForm({ config, mainnet }: { config: GlobalConfig; mainnet: boolean }) {
  const r = config.roles;
  const [roles, setRoles] = useState<Roles>({
    creditsAuthority: shown(String(r.creditsAuthority)),
    houseOpener: shown(String(r.houseOpener)),
    voucherAuthority: shown(String(r.voucherAuthority)),
  });
  const wanted: Roles = {
    creditsAuthority: mainnet ? ZERO : roles.creditsAuthority || ZERO,
    houseOpener: roles.houseOpener || ZERO,
    voucherAuthority: roles.voucherAuthority || ZERO,
  };
  const bad = (Object.values(roles) as string[]).find((a) => a !== "" && !isAddress(a));
  const blocked = bad ? `Not a Solana address: ${bad.slice(0, 12)}…` : roleOverlap(wanted, config);
  const team = config.team.slice(0, config.teamLen).map(String);
  return (
    <div className="space-y-5">
      <Card as="section" aria-labelledby="roles-now" className="space-y-2 p-4 text-sm">
        <h2 id="roles-now" className="panel-head">
          The keys now
        </h2>
        {(Object.keys(LABELS) as (keyof Roles)[]).map((k) => (
          <div key={k}>
            {LABELS[k]}: <Short value={String(config.roles[k]) === ZERO ? null : String(config.roles[k])} />
          </div>
        ))}
        <div>
          Admin: <Short value={String(config.admin)} />
        </div>
        <div>
          Team keys: {team.length}
          {team.length === 1 ? " — the only team key cannot open a house campaign; the house opener can." : ""}
        </div>
      </Card>
      {mainnet ? (
        <Notice tone="info">On mainnet the multisig alone grants credits: no credits authority is named here.</Notice>
      ) : null}
      <Card as="section" aria-labelledby="roles-change" className="space-y-3 p-4">
        <h2 id="roles-change" className="panel-head">
          Name the roles <span className="hint">three different keys, none a team key nor the admin</span>
        </h2>
        <div className="grid grid-cols-1 gap-3 min-[760px]:grid-cols-3">
          {(Object.keys(LABELS) as (keyof Roles)[]).map((k) => (
            <Field
              key={k}
              label={LABELS[k]}
              help={k === "creditsAuthority" && mainnet ? "None on mainnet" : "Empty: no one"}
            >
              {({ id }) => (
                <TextInput
                  id={id}
                  value={roles[k]}
                  disabled={k === "creditsAuthority" && mainnet}
                  spellCheck={false}
                  onChange={(e) => setRoles({ ...roles, [k]: e.target.value.trim() })}
                />
              )}
            </Field>
          ))}
        </div>
        <ActPanel
          act="adminSetter"
          config={config}
          label="name the roles"
          blocked={blocked}
          build={(signer) =>
            buildSetRoles({
              cluster: SITE_CLUSTER,
              admin: createNoopSigner(address(signer)),
              roles: {
                creditsAuthority: address(wanted.creditsAuthority),
                houseOpener: address(wanted.houseOpener),
                voucherAuthority: address(wanted.voucherAuthority),
              },
            })
          }
        />
      </Card>
    </div>
  );
}
