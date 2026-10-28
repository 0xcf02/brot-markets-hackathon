/**
 * Purpose: an opening with a Levain credit (V5-PROGRAM-SPEC 1.0.5 §5.2; Sprint 34): when the box's verdict accepts the
 *          draft, the act sheet builds `user_open_with_credit` with the SDK's `buildOpenWithCredit` from the very
 *          arguments the box checked (its id, tier, question and the config's version), the curve's config for a
 *          graduation campaign, and the config's question grid; then the summary of the bytes and the simulation (A-3,
 *          site-act.ts), and the wallet signs. Nothing is charged; the credit is used once the transaction lands, and a
 *          second try at the same id is refused by the program (the campaign exists), so no retry uses two credits.
 * Version: 0.1.0
 * Sprint:  34 (the site for v5)
 */
"use client";

import { useState } from "react";
import Link from "next/link";
import { Tier } from "@brot/sdk/read";

import { tx } from "@/lib/brot";
import { BUILT_FOR } from "@/lib/deploy";
import { rpc } from "@/lib/rpc";
import { ActSheet } from "@/features/act/act-sheet";
import { prepareSiteAct } from "@/features/act/site-act";
import { readyToReview, type BoxCheck } from "./check";
import { CREDIT } from "./copy-v5";
import type { Draft } from "./draft";
import type { DraftAccounts } from "./reads";

export function CreditOpen(props: {
  check: BoxCheck | null;
  draft: Draft;
  accounts: DraftAccounts | null;
  gridSecs: number | null;
  onSent: () => void;
}) {
  const [opened, setOpened] = useState<bigint | null>(null);
  const { check, draft } = props;
  const ready = check !== null && readyToReview(check, draft) && check.args !== null && check.choice !== null;
  return (
    <div className="space-y-2" data-testid="credit-open">
      <ActSheet
        label={CREDIT.open}
        disabled={!ready}
        onSent={() => {
          if (check?.args) setOpened(check.args.id);
          props.onSent();
        }}
        prepare={async (wallet) => {
          if (!check?.args || !check.choice || !ready) return CREDIT.lead;
          const args = check.args;
          const tier = args.tier as Tier.Loaf | Tier.Batch | Tier.Bakery;
          return prepareSiteAct({
            rpc,
            wallet,
            deploySlot: BUILT_FOR,
            build: (creator) =>
              tx.buildOpenWithCredit({
                creator,
                args: { ...args, tier, expectedParamsVersion: args.expectedParamsVersion },
                metricAccount: check.choice?.metricAccount,
                curveConfig: props.accounts?.curveConfig?.address,
                questionGridSecs: props.gridSecs ?? undefined,
              }),
          });
        }}
      />
      {opened !== null ? (
        <p className="m-0 text-xs">
          {CREDIT.opened(`/c/${opened}`)} <Link href={`/c/${opened}`} className="underline">{`/c/${opened}`}</Link>
        </p>
      ) : null}
    </div>
  );
}
