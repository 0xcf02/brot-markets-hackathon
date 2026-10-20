/**
 * Purpose: the team's sign-in page at /admin/sign-in: connect a wallet, then, for a wallet on the team's list, "Sign in
 *          with …", which has the wallet sign the server's message (access/use-admin-sign-in.ts) and opens the page
 *          asked for. A wallet off the list is told so and never asked to sign; a session already open goes straight
 *          on. Every step and failure is said in a polite live region.
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";
import { ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { shortAddress } from "@/lib/brot";
import { BASE_PATH } from "@/lib/base-path";
import { useInstalledWallet } from "@/features/wallet/use-installed-wallet";
import { panelPath, useAdminSignIn, type SignInStep } from "./access/use-admin-sign-in";
import { useIsTeamWallet } from "./admin-link";
import { ADMIN } from "./copy";

const busy = (step: SignInStep): step is "asking" | "signing" | "checking" =>
  step === "asking" || step === "signing" || step === "checking";

export function SignInPanel({ next }: { next: string | null }) {
  const { publicKey, connected } = useWallet();
  const { connectInstalled, connecting } = useInstalledWallet();
  const team = useIsTeamWallet();
  const { step, signIn, canSign } = useAdminSignIn();
  const router = useRouter();

  // A session already open (another tab, a link from outside) needs no new signature.
  useEffect(() => {
    let live = true;
    fetch(`${BASE_PATH}/admin/auth/session`).then(
      (answer) => live && answer.ok && router.replace(panelPath(next)),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [next, router]);

  return (
    <Card as="section" aria-labelledby="admin-sign-in" className="mx-auto my-10 max-w-md space-y-4 p-6">
      <h1 id="admin-sign-in" className="m-0 flex items-center gap-2 font-display text-3xl font-bold">
        <ShieldCheck className="size-6 text-accent" aria-hidden="true" />
        {ADMIN.signIn.title}
      </h1>
      <p className="m-0 text-sm text-muted">{ADMIN.signIn.intro}</p>
      {!connected || !publicKey ? (
        <Button wide onClick={connectInstalled} disabled={connecting}>
          {ADMIN.signIn.connect}
        </Button>
      ) : !team ? (
        <Notice tone="warn">{ADMIN.signIn.notOnTeam}</Notice>
      ) : (
        <Button wide onClick={() => signIn(next ?? "/admin")} disabled={busy(step) || step === "done" || !canSign}>
          {ADMIN.signIn.sign(shortAddress(publicKey.toBase58()))}
        </Button>
      )}
      <div aria-live="polite" className="min-h-5 text-sm">
        {busy(step) ? <p className="m-0 text-muted">{ADMIN.signIn.steps[step]}</p> : null}
        {team && !canSign ? <Notice tone="warn">{ADMIN.signIn.cannotSign}</Notice> : null}
        {typeof step === "object" ? <Notice tone="danger">{step.failed}</Notice> : null}
      </div>
    </Card>
  );
}
