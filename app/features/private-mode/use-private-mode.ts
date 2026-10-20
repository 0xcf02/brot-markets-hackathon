/**
 * Purpose: the anonymous mode's steps in React, around keys.ts, session.ts and cloak.ts: the session that the main
 *          wallet's signature opens, the campaign wallet it derives, shielding and paying out through Cloak, the
 *          notes found again from the Note Index, the switch to the anonymous wallet, and leaving through Cloak.
 *          One step runs at a time; every signature it lands is listed with its Solscan link (mainnet).
 * Version: 0.1.0
 * Sprint:  Privacy Week (Superteam Brasil), outside the roadmap
 */
"use client";

import { useCallback, useEffect, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import type { Utxo } from "@cloak.dev/sdk";

import { CampaignWalletName, sessionKeypair } from "./campaign-wallet-adapter";
import {
  exitCampaignWallet,
  mainnetBalance,
  notesOfMain,
  payOutFromMain,
  shieldFromMain,
  type MainWallet,
} from "./cloak";
import { ANONYMOUS_MESSAGE, masterFromSignature } from "./keys";
import { SESSION_EVENT, clearSession, readSession, writeSession, type AnonymousSession } from "./session";

export type Landed = { label: string; signature: string };
export type Step = "open" | "shield" | "find" | "payout" | "exit";

const reason = (error: unknown) => (error instanceof Error && error.message ? error.message : "Unknown error");

export function usePrivateMode() {
  const { wallet, connected, disconnect } = useWallet();
  const [session, setSession] = useState<AnonymousSession | null>(null);
  const [campaign, setCampaign] = useState<string | null>(null);
  const [balance, setBalance] = useState<bigint | null>(null);
  const [notes, setNotes] = useState<Utxo[] | null>(null);
  const [busy, setBusy] = useState<Step | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [landed, setLanded] = useState<Landed[]>([]);

  const anonymous = connected && wallet?.adapter.name === CampaignWalletName;
  const main = connected && !anonymous ? (wallet?.adapter as unknown as MainWallet) : null;

  // The session lives in sessionStorage; follow it, and the campaign wallet it derives.
  useEffect(() => {
    const follow = () => {
      const next = readSession();
      setSession(next);
      setNotes(null);
      void sessionKeypair().then((keypair) => setCampaign(keypair?.publicKey.toBase58() ?? null));
    };
    follow();
    window.addEventListener(SESSION_EVENT, follow);
    return () => window.removeEventListener(SESSION_EVENT, follow);
  }, []);

  // The campaign wallet's mainnet balance, read again after each step that moves it.
  const [reads, setReads] = useState(0);
  const refreshBalance = useCallback(() => setReads((n) => n + 1), []);
  useEffect(() => {
    if (!campaign) return;
    let live = true;
    mainnetBalance(campaign).then(
      (lamports) => live && setBalance(lamports),
      () => live && setBalance(null),
    );
    return () => {
      live = false;
    };
  }, [campaign, reads]);

  /** Runs one step; a failure is shown, never swallowed, and the page stays usable. */
  const run = async (step: Step, body: () => Promise<void>) => {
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
  const record = (label: string, signature: string) => setLanded((list) => [...list, { label, signature }]);

  const open = () =>
    run("open", async () => {
      if (!main?.signMessage) throw new Error("This wallet cannot sign messages");
      const signature = await main.signMessage(new TextEncoder().encode(ANONYMOUS_MESSAGE));
      writeSession({ master: await masterFromSignature(signature), index: 0 });
    });

  const another = () => session && writeSession({ ...session, index: session.index + 1 });

  const close = async () => {
    if (anonymous) await disconnect();
    clearSession();
  };

  const shield = (lamports: bigint) =>
    run("shield", async () => {
      if (!session || !main) throw new Error("Connect your main wallet and open the anonymous wallet first");
      const { signature, note } = await shieldFromMain(session.master, main, lamports);
      record("Shield", signature);
      setNotes((list) => [...(list ?? []), note]);
    });

  const find = () =>
    run("find", async () => {
      if (!session) throw new Error("Open the anonymous wallet first");
      setNotes(await notesOfMain(session.master));
    });

  const payOut = (note: Utxo) =>
    run("payout", async () => {
      if (!session || !main || !campaign) throw new Error("Connect your main wallet to authorise the payout");
      record("Pay out", await payOutFromMain(session.master, main, note, campaign));
      setNotes((list) => (list ?? []).filter((n) => n !== note));
      refreshBalance();
    });

  const exit = (destination: string) =>
    run("exit", async () => {
      if (!session) throw new Error("Open the anonymous wallet first");
      const out = await exitCampaignWallet(session.master, session.index, destination);
      record("Shield (campaign wallet)", out.deposit);
      record("Pay out to destination", out.payout);
      refreshBalance();
    });

  return {
    session,
    campaign,
    balance: campaign ? balance : null,
    notes,
    busy,
    error,
    landed,
    main,
    anonymous,
    open,
    another,
    close,
    shield,
    find,
    payOut,
    exit,
    refreshBalance,
  };
}
