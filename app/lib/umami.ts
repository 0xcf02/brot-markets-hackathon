/**
 * Purpose: where our Umami (with session replay and heatmaps) would be loaded from, read from NEXT_PUBLIC_UMAMI_HOST and
 *          NEXT_PUBLIC_UMAMI_WEBSITE_ID at build time; both or nothing. The measurement runs on no route of this app:
 *          components/umami-recorder.tsx loads it only on the pages the published privacy policy names (/welcome and
 *          its decks), which the landing serves, never the app [FD 2026-10-31, Ronaldo; Sprint 37b's fix round]. The
 *          partners' meeting of 20/10/2026 had asked for it on all of /dev0x; the policy and that decision replaced it.
 *          The origin stays in the Content-Security-Policy (next.config.ts) only while set.
 * Version: 0.1.1 (Sprint 37 lane s37c's fix round: the header says where it runs)
 * Sprint:  captação 4 (operação e escala); 37 (lane s37c)
 */
export type Umami = { origin: string; websiteId: string };

const WEBSITE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The measurement's origin and site, or null when either is missing or malformed (an https origin, no path). */
export function umamiFrom(env: Record<string, string | undefined>): Umami | null {
  const host = env.NEXT_PUBLIC_UMAMI_HOST?.trim();
  const websiteId = env.NEXT_PUBLIC_UMAMI_WEBSITE_ID?.trim().toLowerCase();
  if (!host || !websiteId || !WEBSITE_ID.test(websiteId)) return null;
  let url: URL;
  try {
    url = new URL(host);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.pathname !== "/" || url.search || url.username) return null;
  return { origin: url.origin, websiteId };
}
