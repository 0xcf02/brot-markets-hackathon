/**
 * Purpose: /admin/sign-in, where proxy.ts and the guard send anyone without a team session (features/admin): the
 *          wallet signs a message, the server checks it, and the page asked for (`?next=`, only ever under /admin)
 *          opens. Out of search engines.
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import type { Metadata } from "next";

import { SignInPanel } from "@/features/admin/sign-in-panel";

export const metadata: Metadata = { title: "Team sign-in · Brot Markets", robots: { index: false, follow: false } };

export default async function Page({ searchParams }: PageProps<"/admin/sign-in">) {
  const next = (await searchParams).next;
  return <SignInPanel next={typeof next === "string" ? next : null} />;
}
