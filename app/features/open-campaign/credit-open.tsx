/**
 * Purpose: an opening with a Levain credit (V5-PROGRAM-SPEC 1.0.5 §5.2; Sprint 34): when the box's verdict accepts the
 *          draft, the act sheet prepares `user_open_with_credit` from the very arguments the box checked
 *          (credit-act.ts: A-3 through site-act.ts, the three rents in the most it takes), and the wallet signs.
 *          Nothing is charged; the credit is used once the transaction lands. The paid opening's retry guard holds
 *          here too: the record is saved at the hand-off, deleted when the wallet refused, and otherwise watched until
 *          the campaign at its id is this wallet's or the blockhash expired; the box keeps that id meanwhile, so no
 *          retry, reload included, uses two credits. The sheet starts over when the box's arguments change. While the
 *          box is not ready, the reason is said beside the button (2026-11-05: a demo met a disabled button alone).
 *          Once the watch finds the campaign at its id on-chain, this wallet's, the box takes the person to its page
 *          (`onOpened`; never after the sheet left the screen).
 * Version: 0.3.1 (Sprint 45's fix round: Brot's hours and the calendar again before the wallet; 0.3.0, to the
 *          campaign's page once it opened; 0.2.1, the reason beside the button)
 * Sprint:  34 (the site for v5); outside the roadmap, 2026-11-05; 45
 */
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";

import { BUILT_FOR } from "@/lib/deploy";
import { rpc } from "@/lib/rpc";
import { ActSheet } from "@/features/act/act-sheet";
import { actKey } from "@/features/act/sign-check";
import { readyToReview, type BoxCheck } from "./check";
import { CREDIT } from "./copy-v5";
import { creditAnswered, creditHandOff, creditHoursRefusal, prepareCreditOpening } from "./credit-act";
import type { Draft } from "./draft";
import type { DraftAccounts } from "./reads";
import type { PendingOpening } from "./retry-guard";
import { poolAddresses } from "./pool-check";
import { settleOpening } from "./submit";
import { openingStore } from "./use-open-box";

/** The credit sheet's element, which the preview's and the phone bar's button scroll to. */
export const CREDIT_OPEN_ID = "credit-open";

/** Brings the credit's own button into view and focuses it (the preview's and the phone bar's button). */
export function goToCreditOpen() {
  const sheet = document.getElementById(CREDIT_OPEN_ID);
  sheet?.scrollIntoView({ behavior: "smooth", block: "center" });
  sheet?.querySelector("button")?.focus({ preventScroll: true });
}

export function CreditOpen(props: {
  check: BoxCheck | null;
  draft: Draft;
  accounts: DraftAccounts | null;
  gridSecs: number | null;
  onSent: () => void;
  /** The campaign at `id` is open on-chain and this wallet's: the box goes to its page. */
  onOpened: (id: bigint) => void;
  /** Why the box is not ready yet, in the notice's words (price-wait.ts), said beside the button. */
  reason: string | null;
}) {
  const [opened, setOpened] = useState<bigint | null>(null);
  const store = useMemo(() => openingStore(), []);
  /** The wallet and id the sheet's act was prepared for, then the record saved at its hand-off. */
  const preparedFor = useRef<{ wallet: string; id: bigint } | null>(null);
  const handed = useRef<PendingOpening | null>(null);
  /** Whether the sheet is still on screen: a watch that ends after the person left never moves them. */
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const { check, draft } = props;
  const ready = check !== null && readyToReview(check, draft) && check.args !== null && check.choice !== null;
  /** Watches the handed record to its end (the paid flow's rule), then the box reads the chain and draws a new id. */
  const watch = (record: PendingOpening | null) => {
    if (!record) return;
    void settleOpening(rpc, record, store).then((outcome) => {
      const landed = outcome.kind === "opened" || outcome.kind === "already";
      if (landed) setOpened(outcome.id);
      props.onSent();
      if (landed && live.current) props.onOpened(outcome.id);
    });
  };
  return (
    <div className="space-y-2" id={CREDIT_OPEN_ID} data-testid="credit-open">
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
          const hours = await creditHoursRefusal(rpc, check.args); // Sprint 45: the hours again, at the chain's clock
          if (hours) return hours;
          preparedFor.current = { wallet, id: check.args.id };
          return prepareCreditOpening({
            rpc,
            wallet,
            args: check.args,
            metricAccount: check.choice.metricAccount,
            curveConfig: props.accounts?.curveConfig?.address,
            // Sprint 43: a pool-average opening passes the four accounts its pool names.
            poolAccounts: poolAddresses(props.accounts?.pool ?? null),
            gridSecs: props.gridSecs,
            deploySlot: BUILT_FOR,
          });
        }}
      />
      {!ready && props.reason ? (
        <p className="m-0 text-xs text-muted" data-testid="credit-reason">
          {props.reason}
        </p>
      ) : null}
      {opened !== null ? (
        <p className="m-0 text-xs">
          {CREDIT.opened(`/c/${opened}`)} <Link href={`/c/${opened}`} className="underline">{`/c/${opened}`}</Link>
        </p>
      ) : null}
    </div>
  );
}
