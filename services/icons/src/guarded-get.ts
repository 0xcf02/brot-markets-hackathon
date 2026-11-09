/**
 * Purpose: one GET of a creator's URL, as the icon service's fetch rules allow it (Sprint 43 §7.2, item 3): the host
 *          resolved once, every address it resolves to public (address.ts), and the connection made to the checked
 *          address with the host name kept for TLS (SNI and the certificate check), so there is no second lookup and no
 *          DNS rebinding. No redirect is followed here (the caller re-checks each, fetch-icon.ts). 3 s until the
 *          answer's head, 5 s in all, the body cut off while reading once past `maxBytes` (or refused at once when its
 *          declared length is larger). No cookie, no credential, a fixed user agent. Failures are `IconRefused` with a
 *          reason's name, never the URL, so a log cannot carry it.
 * Version: 0.1.0
 * Sprint:  43 (the token beside its ticker)
 */
import { lookup } from "node:dns/promises";
import https from "node:https";
import type { IncomingMessage } from "node:http";
import { isIP } from "node:net";

import { isPublicAddress } from "./address";

export const HEAD_MS = 3_000;
export const TOTAL_MS = 5_000;
const USER_AGENT = "BrotIcons/0.1 (+https://brot.markets)";

export type IconReason =
  | "bad_uri"
  | "private_address"
  | "unresolved"
  | "timeout"
  | "network"
  | "http_status"
  | "too_large"
  | "too_many_redirects"
  | "bad_json"
  | "no_image"
  | "not_raster"
  | "not_mint"
  | "no_metadata"
  | "rpc";

export class IconRefused extends Error {
  constructor(readonly reason: IconReason) {
    super(reason);
    this.name = "IconRefused";
  }
}

export type Got = { status: number; location: string | null; contentType: string | null; body: Uint8Array };
export type Resolve = (host: string) => Promise<string[]>;
/** Opens the request to `address` for `url`; the test kit swaps it for a loopback server. */
export type Open = (address: string, url: URL, signal: AbortSignal) => Promise<IncomingMessage>;
export type GetDeps = { resolve: Resolve; open: Open; headMs: number; totalMs: number };

const systemResolve: Resolve = async (host) =>
  (await lookup(host, { all: true, verbatim: true })).map((a) => a.address);

const httpsOpen: Open = (address, url, signal) =>
  new Promise((resolve, reject) => {
    const literal = isIP(url.hostname.replace(/^\[|\]$/g, "")) !== 0;
    const request = https.request({
      host: address,
      port: 443,
      servername: literal ? undefined : url.hostname,
      path: `${url.pathname}${url.search}`,
      method: "GET",
      headers: { host: url.host, accept: "application/json, image/*;q=0.9", "user-agent": USER_AGENT },
      agent: false,
      signal,
      lookup: () => {
        throw new Error("no second lookup");
      },
    });
    request.on("response", resolve);
    request.on("error", reject);
    request.end();
  });

export const DEFAULT_GET: GetDeps = { resolve: systemResolve, open: httpsOpen, headMs: HEAD_MS, totalMs: TOTAL_MS };

/** The address to connect to: the literal itself, or the first of the host's addresses once all are public. */
async function checkedAddress(url: URL, deps: GetDeps, signal: AbortSignal): Promise<string> {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(host) !== 0 ? [host] : await Promise.race([deps.resolve(host), aborted(signal)]);
  if (addresses.length === 0) throw new IconRefused("unresolved");
  if (!addresses.every(isPublicAddress)) throw new IconRefused("private_address");
  return addresses[0];
}

const aborted = (signal: AbortSignal) =>
  new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(new IconRefused("timeout"))));

/** The body, refused once past `max` bytes (declared or counted). */
async function capped(answer: IncomingMessage, max: number): Promise<Uint8Array> {
  if (Number(answer.headers["content-length"]) > max) {
    answer.destroy();
    throw new IconRefused("too_large");
  }
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of answer as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > max) {
      answer.destroy();
      throw new IconRefused("too_large");
    }
    parts.push(chunk);
  }
  const body = new Uint8Array(size);
  parts.reduce((at, part) => (body.set(part, at), at + part.byteLength), 0);
  return body;
}

/** One guarded GET of `url`, its body at most `maxBytes`. */
export async function guardedGet(url: URL, maxBytes: number, deps: GetDeps = DEFAULT_GET): Promise<Got> {
  const total = new AbortController();
  const totalTimer = setTimeout(() => total.abort(), deps.totalMs);
  const head = new AbortController();
  const headTimer = setTimeout(() => head.abort(), deps.headMs);
  const signal = AbortSignal.any([total.signal, head.signal]);
  try {
    const address = await checkedAddress(url, deps, signal);
    const answer = await Promise.race([deps.open(address, url, signal), aborted(signal)]);
    clearTimeout(headTimer);
    const status = answer.statusCode ?? 0;
    const location = answer.headers.location ?? null;
    const contentType = answer.headers["content-type"] ?? null;
    if (status >= 300 && status < 400) {
      answer.destroy();
      return { status, location, contentType, body: new Uint8Array(0) };
    }
    const body = await Promise.race([capped(answer, maxBytes), aborted(total.signal)]);
    return { status, location, contentType, body };
  } catch (error) {
    if (error instanceof IconRefused) throw error;
    throw new IconRefused(signal.aborted ? "timeout" : "network");
  } finally {
    clearTimeout(totalTimer);
    clearTimeout(headTimer);
  }
}
