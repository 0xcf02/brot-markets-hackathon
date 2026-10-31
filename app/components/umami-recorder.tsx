/**
 * Purpose: Umami's session recorder (components/umami.tsx), loaded on every page but the co-creator's (Sprint 37b,
 *          /open/cosign): that page shows a half-signed opening, two wallets and their split, none of which Brot keeps,
 *          so no replay of it is ever recorded. The page is opened from a link (a full load), so the recorder is not
 *          already running there.
 * Version: 0.0.1
 * Sprint:  37b (the co-creator opening, switched off)
 */
"use client";

import Script from "next/script";
import { usePathname } from "next/navigation";

/** The routes the recorder never loads on (paths without the site's base path, as `usePathname` gives them). */
export const UNRECORDED = ["/open/cosign"] as const;

export const recorded = (path: string | null): boolean =>
  path !== null && !UNRECORDED.some((route) => path === route || path.startsWith(`${route}/`));

export function UmamiRecorder({ src, websiteId }: { src: string; websiteId: string }) {
  const path = usePathname();
  if (!recorded(path)) return null;
  return <Script src={src} data-website-id={websiteId} strategy="afterInteractive" />;
}
