/**
 * Purpose: which URL the icon service may fetch, from the text a token creator wrote (Sprint 43 §7.2, item 3, "URL"):
 *          at most 2,048 characters; `ipfs://<cid>/…` and `ar://<id>/…` rewritten to the one configured gateway of each
 *          (`ICONS_IPFS_GATEWAY`, `ICONS_ARWEAVE_GATEWAY`), and no icon when that gateway is not set; an `https://` URL
 *          whose path is `/ipfs/<cid>…`, on any host, or whose host is `<cid>.ipfs.<gateway>` (the subdomain form, as
 *          WIF's metadata writes it), rewritten to the IPFS gateway too, since public gateways answer such requests
 *          with 429 or are gone (only in the creator's text: a redirect's target is taken as the gateway sends it); a link
 *          on the gateway itself, or on its own subdomains, is kept. After that only `https:` on port 443 with no user name or password; the fragment is
 *          dropped. Anything else is null: no icon. Pure; the address rule is guarded-get.ts's.
 * Version: 0.1.0
 * Sprint:  43 (the token beside its ticker)
 */

export const MAX_URL = 2_048;
export type Gateways = { ipfs: string | null; arweave: string | null };

/** An IPFS content id as gateways take it: CIDv0 (`Qm…`, base58) or CIDv1 in base32 (`b…`). */
const CID = /^(Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]{50,})$/;

const onGateway = (gateway: string | null, path: string): string | null =>
  gateway === null ? null : `${gateway.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;

/**
 * The URL to fetch for `raw`, or null when it may not be fetched. `rewrite` false (a redirect's `Location`) keeps the
 * IPFS links of an `https://` URL as they are: a gateway that sends its visitor to another gateway would otherwise be
 * sent back to itself. `ipfs://` and `ar://` are rewritten whatever it says, since nothing else can fetch them.
 */
export function iconUrl(raw: string, gateways: Gateways, rewrite = true): URL | null {
  const text = raw.trim();
  if (text.length === 0 || text.length > MAX_URL) return null;
  let rewritten: string | null = text;
  const scheme = text.match(/^([a-z][a-z0-9+.-]*):\/\//i)?.[1].toLowerCase();
  if (scheme === "ipfs") rewritten = onGateway(gateways.ipfs, `ipfs/${text.slice(7).replace(/^ipfs\//, "")}`);
  else if (scheme === "ar") rewritten = onGateway(gateways.arweave, text.slice(5));
  if (rewritten === null || rewritten.length > MAX_URL) return null;
  let url: URL;
  try {
    url = new URL(rewritten);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || (url.port !== "" && url.port !== "443") || url.username || url.password) return null;
  url.hash = "";
  if (gateways.ipfs === null || !rewrite) return url.toString().length > MAX_URL ? null : url;
  // The gateway's own links stay as they are: a gateway that redirects /ipfs/<cid> to its <cid>.ipfs. subdomain would
  // otherwise be sent back to its path form, and back again, until the redirect cap.
  const gatewayHost = new URL(gateways.ipfs).hostname;
  if (url.hostname === gatewayHost || url.hostname.endsWith(`.${gatewayHost}`))
    return url.toString().length > MAX_URL ? null : url;
  const subdomain = url.hostname.match(/^([a-z0-9]+)\.ipfs\./);
  if (subdomain && CID.test(subdomain[1]))
    return iconUrl(onGateway(gateways.ipfs, `ipfs/${subdomain[1]}${url.pathname}${url.search}`)!, gateways);
  const pathCid = url.pathname.match(/^\/ipfs\/([^/]+)/)?.[1];
  if (pathCid && CID.test(pathCid)) return iconUrl(onGateway(gateways.ipfs, `${url.pathname}${url.search}`)!, gateways);
  return url.toString().length > MAX_URL ? null : url;
}

/** A gateway setting: unset is null; anything but an https origin (with an optional path) stops the start. */
export function gatewayOf(raw: string | undefined, name: string): string | null {
  const text = raw?.trim();
  if (!text) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new Error(`${name} is not a URL`);
  }
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash)
    throw new Error(`${name} must be an https URL with no credentials, query or fragment`);
  return text.replace(/\/+$/, "");
}
