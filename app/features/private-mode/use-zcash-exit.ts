/**
 * Purpose: the Zcash exit's steps in React, around one-click.ts and zcash.ts: quote the campaign wallet's whole
 *          mainnet balance into ZEC at a shielded address, send it to 1Click's deposit address, then follow the swap
 *          until ZEC lands (or 1Click refunds the campaign wallet). Mounted per campaign wallet (keyed by address).
 * Version: 0.1.0
 * Sprint:  Privacy Week (Superteam Brasil), outside the roadmap
 */
"use client";

import { useEffect, useState } from "react";

import { FINAL_STATES, quoteSolToZec, submitDeposit, swapStatus, type SwapState, type ZecQuote } from "./one-click";
import type { AnonymousSession } from "./session";
import { sendToDeposit, zcashExitAmount } from "./zcash";

const STATUS_MS = 5_000;
const reason = (error: unknown) => (error instanceof Error && error.message ? error.message : "Unknown error");

export function useZcashExit(session: AnonymousSession | null, campaign: string | null, onMoved: () => void) {
  const [quote, setQuote] = useState<ZecQuote | null>(null);
  const [deposit, setDeposit] = useState<string | null>(null);
  const [state, setState] = useState<SwapState | null>(null);
  const [zcash, setZcash] = useState<{ hash: string; explorerUrl: string }[]>([]);
  const [busy, setBusy] = useState<"quote" | "send" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (step: "quote" | "send", body: () => Promise<void>) => {
    if (busy) return;
    setBusy(step);
    setError(null);
    try {
      await body();
    } catch (failure) {
      setError(reason(failure));
    } finally {
      setBusy(null);
    }
  };

  const getQuote = (recipient: string) =>
    run("quote", async () => {
      if (!session || !campaign) throw new Error("Open the anonymous wallet first");
      setQuote(null);
      const lamports = await zcashExitAmount(session.master, session.index);
      if (lamports === 0n) throw new Error("The campaign wallet holds no SOL on mainnet");
      setQuote(await quoteSolToZec(lamports, recipient, campaign));
    });

  const send = () =>
    run("send", async () => {
      if (!session || !quote?.depositAddress) throw new Error("Get a quote first");
      const signature = await sendToDeposit(session.master, session.index, quote.depositAddress, quote.amountIn);
      setDeposit(signature);
      setState("PENDING_DEPOSIT");
      onMoved();
      void submitDeposit(signature, quote.depositAddress);
    });

  // After the SOL is sent, follow the swap until it ends.
  const address = deposit ? quote?.depositAddress : undefined;
  const done = state !== null && FINAL_STATES.includes(state);
  useEffect(() => {
    if (!address || done) return;
    let live = true;
    const timer = setInterval(() => {
      swapStatus(address).then(
        (next) => {
          if (!live) return;
          setState(next.state);
          setZcash(next.zcash);
        },
        () => undefined,
      );
    }, STATUS_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [address, done]);

  return { quote, deposit, state, zcash, busy, error, getQuote, send };
}
