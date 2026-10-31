/**
 * Purpose: loads our Umami on every page of the site (lib/umami.ts): the tracker, which counts the pages as they change,
 *          and the recorder, for session replay and heatmaps. Query strings and, since Sprint 37b, a URL's fragment are
 *          left out (a co-creator link carries a half-signed opening in its fragment, which no server of ours may keep),
 *          and typed text is masked by Umami's recorder, which never loads on the co-creator's page (umami-recorder.tsx).
 *          Renders nothing when the measurement is not configured.
 * Version: 0.1.1 (Sprint 37b: the fragment left out, the recorder off the co-creator's page)
 * Sprint:  captação 4 (operação e escala); 37b
 */
import Script from "next/script";
import { umamiFrom } from "@/lib/umami";
import { UmamiRecorder } from "./umami-recorder";

export function UmamiScripts() {
  const umami = umamiFrom({
    NEXT_PUBLIC_UMAMI_HOST: process.env.NEXT_PUBLIC_UMAMI_HOST,
    NEXT_PUBLIC_UMAMI_WEBSITE_ID: process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID,
  });
  if (!umami) return null;
  return (
    <>
      <Script
        src={`${umami.origin}/script.js`}
        data-website-id={umami.websiteId}
        data-exclude-search="true"
        data-exclude-hash="true"
        strategy="afterInteractive"
      />
      <UmamiRecorder src={`${umami.origin}/recorder.js`} websiteId={umami.websiteId} />
    </>
  );
}
