/**
 * Purpose: an opening with a Levain credit (V5-PROGRAM-SPEC 1.0.5 §5.2; Sprint 34): when the box's verdict accepts the
 *          draft, the act sheet prepares `user_open_with_credit` from the very arguments the box checked
 *          (credit-act.ts: A-3 through site-act.ts, the three rents in the most it takes), and the wallet signs.
 *          Nothing is charged; the credit is used once the transaction lands. The paid opening's retry guard holds
 *          here too: the record is saved at the hand-off, deleted when the wallet refused, and otherwise watched until
 *          the campaign at its id is this wallet's or the blockhash expired; the box keeps that id meanwhile, so no
 *          retry, reload included, uses two credits. The sheet starts over when the box's arguments change.
 * Version: 0.2.0 (the review round: the retry guard, the rents, the sheet keyed by its inputs; 0.1.0, built)
 * Sprint:  34 (the site for v5)
 */
"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";

import { BUILT_FOR } from "@/lib/deploy";
import { rpc } from "@/lib/rpc";
import { ActSheet } from "@/features/act/act-sheet";
import { actKey } from "@/features/act/sign-check";
import { readyToReview, type BoxCheck } from "./check";
import { CREDIT } from "./copy-v5";
import { creditAnswered, creditHandOff, prepareCreditOpening } from "./credit-act";
import type { Draft } from "./draft";
import type { DraftAccounts } from "./reads";
import type { PendingOpening } from "./retry-guard";
import { settleOpening } from "./submit";
import { openingStore } from "./use-open-box";

export function CreditOpen(props: {
  check: BoxCheck | null;
  draft: Draft;
  accounts: DraftAccounts | null;
  gridSecs: number | null;
  onSent: () => void;
}) {
  const [opened, setOpened] = useState<bigint | null>(null);
  const store = useMemo(() => openingStore(), []);
  /** The wallet and id the sheet's act was prepared for, then the record saved at its hand-off. */
  const preparedFor = useRef<{ wallet: string; id: bigint } | null>(null);
  const handed = useRef<PendingOpening | null>(null);
  const { check, draft } = props;
  const ready = check !== null && readyToReview(check, draft) && check.args !== null && check.choice !== null;
  /** Watches the handed record to its end (the paid flow's rule), then the box reads the chain and draws a new id. */
  const watch = (record: PendingOpening | null) => {
    if (!record) return;
    void settleOpening(rpc, record, store).then((outcome) => {
      if (outcome.kind === "opened" || outcome.kind === "already") setOpened(outcome.id);
      props.onSent();
    });
  };
  return (
    <div className="space-y-2" data-testid="credit-open">
      <ActSheet
        key={actKey(check?.args ?? null, props.gridSecs)}
        label={CREDIT.open}
        disabled={!ready}
        onHandOff={(act) => {
          const p = preparedFor.current;
          handed.current = p ? creditHandOff(store, p.wallet, p.id, act) : null;
          return handed.current !== null; // no record saved: never handed over unguarded
        }}
        onSent={(signature) => {
          if (preparedFor.current) setOpened(preparedFor.current.id);
          watch(handed.current && creditAnswered(store, handed.current, { signature }));
        }}
        onNotSent={() => void (handed.current && creditAnswered(store, handed.current, { notSent: true }))}
        onMaybeSent={() => watch(handed.current && creditAnswered(store, handed.current, { maybe: true }))}
        prepare={async (wallet) => {
          if (!check?.args || !check.choice || !ready) return CREDIT.lead;
          preparedFor.current = { wallet, id: check.args.id };
          return prepareCreditOpening({
            rpc,
            wallet,
            args: check.args,
            metricAccount: check.choice.metricAccount,
            curveConfig: props.accounts?.curveConfig?.address,
            gridSecs: props.gridSecs,
            deploySlot: BUILT_FOR,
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
