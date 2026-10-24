/**
 * Purpose: loads our Umami on every page of the site (lib/umami.ts): the tracker, which counts the pages as they change,
 *          and the recorder, for session replay and heatmaps. Query strings are left out and typed text is masked by
 *          Umami's recorder. Renders nothing when the measurement is not configured.
 * Version: 0.1.0
 * Sprint:  captação 4 (operação e escala)
 */
import Script from "next/script";
import { umamiFrom } from "@/lib/umami";

export function UmamiScripts() {
  const umami = umamiFrom({
    NEXT_PUBLIC_UMAMI_HOST: process.env.NEXT_PUBLIC_UMAMI_HOST,
    NEXT_PUBLIC_UMAMI_WEBSITE_ID: process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID,
  });
  if (!umami) return null;
  return (
    <>
      <Script src={`${umami.origin}/script.js`} data-website-id={umami.websiteId} data-exclude-search="true" strategy="afterInteractive" />
      <Script src={`${umami.origin}/recorder.js`} data-website-id={umami.websiteId} strategy="afterInteractive" />
    </>
  );
}
