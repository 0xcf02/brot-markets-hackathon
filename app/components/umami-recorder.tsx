/**
 * Purpose: where the site loads our Umami (components/umami.tsx): only on the pages the published privacy policy says
 *          are measured (docs/legal/PRIVACY-POLICY.md: /welcome and the decks it opens; "the rest of the site measures
 *          nothing") [FD 2026-10-31, Ronaldo; to review with the partners]. Those pages are served by the landing, not
 *          by this app, so the app's own routes load neither the tracker nor the session recorder. Never on the
 *          co-creator's page, whose link carries a half-signed opening (Sprint 37b, privacy M1 and M2).
 * Version: 0.1.0 (the fix round: the tracker and the recorder on the policy's pages only)
 * Sprint:  37b (the co-creator opening, switched off)
 */
"use client";

import Script from "next/script";
import { usePathname } from "next/navigation";

/** The pages the policy names as measured (paths without the site's base path, as `usePathname` gives them). */
export const MEASURED = ["/welcome"] as const;
/** The routes never measured, whatever the list above says. */
export const UNRECORDED = ["/open/cosign"] as const;

const under = (path: string, route: string) => path === route || path.startsWith(`${route}/`);

/** Whether Umami loads on `path`: a page the policy names, and never the co-creator's. */
export const measured = (path: string | null): boolean =>
  path !== null && MEASURED.some((r) => under(path, r)) && !UNRECORDED.some((r) => under(path, r));

export function UmamiOnMeasured({ origin, websiteId }: { origin: string; websiteId: string }) {
  if (!measured(usePathname())) return null;
  return (
    <>
      <Script
        src={`${origin}/script.js`}
        data-website-id={websiteId}
        data-exclude-search="true"
        data-exclude-hash="true"
        strategy="afterInteractive"
      />
      <Script src={`${origin}/recorder.js`} data-website-id={websiteId} strategy="afterInteractive" />
    </>
  );
}
