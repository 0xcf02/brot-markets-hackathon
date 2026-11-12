/**
 * Purpose: from a token's metadata uri to a checked picture (Sprint 43 §7.2, item 3): the uri through the URL rules
 *          (url.ts), then its JSON (at most 64 KiB, status 200, UTF-8, an object), then its `image` field through the
 *          same rules, then the image (at most 512 KiB) sniffed by its own bytes (image.ts). Each GET is guarded-get.ts's,
 *          and at most two redirects are followed per GET, each `Location` resolved against the URL that sent it and
 *          checked again as a new URL, so a redirect cannot reach an address or scheme the rules refuse (its IPFS links
 *          are not rewritten to the gateway again, url.ts). Since the security review (M1) one fetch, both stages and
 *          every redirect, has one budget of 10 s, each GET's own limits cut to what is left, and at most three
 *          redirects in all, so a host that trickles every answer cannot hold a fetch slot for half a minute.
 *          Failures are a reason's name only.
 * Version: 0.2.0 (the security review: one budget and one redirect count per fetch; 0.1.0, the pipeline)
 * Sprint:  43 (the token beside its ticker)
 */
import { DEFAULT_GET, guardedGet, IconRefused, type GetDeps, type Got } from "./guarded-get";
import { sniffImage, type ImageType } from "./image";
import { iconUrl, type Gateways } from "./url";

export const MAX_JSON = 64 * 1_024;
export const MAX_IMAGE = 512 * 1_024;
/** Redirects followed by one GET, and by one fetch in all (the JSON's and the picture's together). */
export const MAX_REDIRECTS = 2;
export const MAX_REDIRECTS_IN_ALL = 3;
/** One fetch's whole time, the JSON and the picture with their redirects. */
export const FETCH_BUDGET_MS = 10_000;

export type Icon = { bytes: Uint8Array; type: ImageType };
export type FetchDeps = { gateways: Gateways; get?: GetDeps; budgetMs?: number; now?: () => number };
/** What one fetch has left: its deadline and the redirects it may still follow. */
type Trip = { until: number; redirects: number; now: () => number };

/** The GET's limits, cut to the time the fetch has left; a fetch out of time is a timeout. */
function within(trip: Trip, base: GetDeps): GetDeps {
  const left = trip.until - trip.now();
  if (left <= 0) throw new IconRefused("timeout");
  return { ...base, headMs: Math.min(base.headMs, left), totalMs: Math.min(base.totalMs, left) };
}

const checked = (raw: string, gateways: Gateways, rewrite = true): URL => {
  const url = iconUrl(raw, gateways, rewrite);
  if (url === null) throw new IconRefused("bad_uri");
  return url;
};

/** GET `url`, following at most two redirects (and the trip's), each checked again; the final answer must be 200. */
async function follow(first: URL, maxBytes: number, deps: FetchDeps, trip: Trip): Promise<Got> {
  let url = first;
  for (let hop = 0; ; hop += 1) {
    const got = await guardedGet(url, maxBytes, within(trip, deps.get ?? DEFAULT_GET));
    if (got.status >= 300 && got.status < 400) {
      if (hop >= MAX_REDIRECTS || trip.redirects >= MAX_REDIRECTS_IN_ALL) throw new IconRefused("too_many_redirects");
      trip.redirects += 1;
      if (!got.location) throw new IconRefused("http_status");
      let next: string;
      try {
        next = new URL(got.location, url).toString();
      } catch {
        throw new IconRefused("bad_uri");
      }
      url = checked(next, deps.gateways, false);
      continue;
    }
    if (got.status !== 200) throw new IconRefused("http_status");
    return got;
  }
}

/** The `image` field of a metadata JSON document. */
function imageField(body: Uint8Array): string {
  let doc: unknown;
  try {
    doc = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
  } catch {
    throw new IconRefused("bad_json");
  }
  const image =
    doc !== null && typeof doc === "object" && !Array.isArray(doc) ? (doc as { image?: unknown }).image : null;
  if (typeof image !== "string" || image.trim() === "") throw new IconRefused("no_image");
  return image;
}

/** The checked picture the metadata at `uri` names; throws `IconRefused` with the reason. */
export async function fetchIcon(uri: string, deps: FetchDeps): Promise<Icon> {
  const now = deps.now ?? Date.now;
  const trip: Trip = { until: now() + (deps.budgetMs ?? FETCH_BUDGET_MS), redirects: 0, now };
  const json = await follow(checked(uri, deps.gateways), MAX_JSON, deps, trip);
  const picture = await follow(checked(imageField(json.body), deps.gateways), MAX_IMAGE, deps, trip);
  const sniffed = sniffImage(picture.body);
  if (sniffed === null) throw new IconRefused("not_raster");
  return { bytes: picture.body, type: sniffed.type };
}
