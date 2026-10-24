/**
 * Purpose: the site's own measurement (decision of the partners' meeting of 20/10/2026: the same tracking as /welcome on
 *          all of /dev0x, where the closed beta runs): our Umami, with session replay and heatmaps, read from
 *          NEXT_PUBLIC_UMAMI_HOST and NEXT_PUBLIC_UMAMI_WEBSITE_ID at build time. Both or nothing: without them the site
 *          loads no script and its Content-Security-Policy stays as it was. Turned on only after the privacy policy
 *          says so.
 * Version: 0.1.0
 * Sprint:  captação 4 (operação e escala)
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
