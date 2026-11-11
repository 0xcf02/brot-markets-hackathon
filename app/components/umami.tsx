/**
 * Purpose: our Umami (lib/umami.ts), the tracker and the session recorder, loaded only on the pages the published
 *          privacy policy names as measured (umami-recorder.tsx) [FD 2026-10-31, Ronaldo]: query strings and fragments
 *          left out, typed text masked by the recorder. Renders nothing when the measurement is not configured.
 * Version: 0.2.0 (37b's fix round: only the policy's pages; 0.1.1, 37b: the fragment left out)
 * Sprint:  captação 4 (operação e escala); 37b
 */
import { umamiFrom } from "@/lib/umami";
import { UmamiOnMeasured } from "./umami-recorder";

export function UmamiScripts() {
  const umami = umamiFrom({
    NEXT_PUBLIC_UMAMI_HOST: process.env.NEXT_PUBLIC_UMAMI_HOST,
    NEXT_PUBLIC_UMAMI_WEBSITE_ID: process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID,
  });
  if (!umami) return null;
  return <UmamiOnMeasured origin={umami.origin} websiteId={umami.websiteId} />;
}
