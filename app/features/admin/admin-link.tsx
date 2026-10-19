/**
 * Purpose: "Admin" in the top bar and in the phone menu, shown only after hydration and only while the connected wallet
 *          is on the team's list (access/allowlist.ts), decided in the browser so no visitor's wallet is ever sent
 *          anywhere to ask. It is a link, not a key: /admin still asks the wallet to sign in, and the server checks it.
 *          Never prefetched: before the sign-in the server answers it with a redirect, which is not worth keeping.
 * Version: 0.1.1 (no prefetch)
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";
import { ShieldCheck } from "lucide-react";

import { cx } from "@/components/ui/cx";
import { useIsClient } from "@/lib/use-is-client";
import { isAdminWallet } from "./access/allowlist";
import { ADMIN } from "./copy";

/** True once hydrated while a team wallet is connected. */
export function useIsTeamWallet(): boolean {
  const { publicKey } = useWallet();
  return useIsClient() && isAdminWallet(publicKey?.toBase58());
}

export function AdminLink({ variant, onNavigate }: { variant: "top" | "menu"; onNavigate?: () => void }) {
  const team = useIsTeamWallet();
  const pathname = usePathname();
  if (!team) return null;
  const here = pathname === "/admin" || pathname.startsWith("/admin/");
  return (
    <Link
      href="/admin"
      prefetch={false}
      onClick={onNavigate}
      aria-current={here ? "page" : undefined}
      className={cx(variant === "top" && "btn max-[860px]:hidden", variant === "top" && here && "border-accent")}
    >
      <ShieldCheck className="size-4" aria-hidden="true" />
      {ADMIN.button}
    </Link>
  );
}
