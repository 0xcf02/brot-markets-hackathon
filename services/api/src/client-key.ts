/**
 * Purpose: the opaque client key the read API sends the ledger in `x-brot-client` for the Crumbs routes (V5-PROGRAM-SPEC
 *          1.0 §9.3; Sprint 32's privacy review; Sprint 34): taken from the connection, never from a header the browser
 *          chose. The address is the peer's, except when the peer is loopback and the operator trusts Cloudflare's
 *          `cf-connecting-ip` (`API_TRUST_CF_CONNECTING_IP=on`: behind the server's tunnel every connection is
 *          loopback); then that header's, which must parse as an address. IPv4 is kept as is, an IPv4-mapped IPv6
 *          address becomes its IPv4, and any other IPv6 address is cut to its /64 (one household or one server is one
 *          client). The key is `base64url(HMAC-SHA256(salt, address))` cut to 32 characters, the salt random per
 *          process: the ledger never sees an address, and the API keeps none. `networkOf` names the address's /24 or
 *          /48 for the coarser limit. With a tunnel secret set, crumbs-proxy.ts trusts the header only on a request
 *          carrying it (`x-brot-tunnel`, set by Cloudflare). Since the hardening of 2026-11-17, `trustedClientOf` names
 *          the client a per-client limit may count (the icons route, the API's own gate), or none: a loopback peer is
 *          never a client, since behind the tunnel it is every visitor at once.
 * Version: 0.3.0 (2026-11-17: the trusted client or none; 0.2.0, the review round: the network; 0.1.0, Sprint 34)
 * Sprint:  34 (the site on v5: Crumbs through the read API); security hardening, 2026-11-17
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

type Parsed = { v: 4; text: string; bytes: number[] } | { v: 6; groups: number[] };

const OCTET = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;
const GROUP = /^[0-9a-f]{1,4}$/;

function ipv4(text: string): number[] | null {
  const parts = text.split(".");
  if (parts.length !== 4 || !parts.every((p) => OCTET.test(p))) return null;
  return parts.map(Number);
}

/** The eight 16-bit groups of an IPv6 address (`::` expanded, a dotted IPv4 tail read as two groups), or null. */
function ipv6(raw: string): number[] | null {
  const text = raw.toLowerCase().replace(/%.*$/, ""); // a zone id names an interface, not a host
  if (!text.includes(":")) return null;
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const groupsOf = (part: string): number[] | null => {
    if (part === "") return [];
    const out: number[] = [];
    const pieces = part.split(":");
    for (let i = 0; i < pieces.length; i += 1) {
      const piece = pieces[i];
      if (i === pieces.length - 1 && piece.includes(".")) {
        const four = ipv4(piece);
        if (!four) return null;
        out.push((four[0] << 8) | four[1], (four[2] << 8) | four[3]);
      } else if (GROUP.test(piece)) out.push(parseInt(piece, 16));
      else return null;
    }
    return out;
  };
  const head = groupsOf(halves[0]);
  const tail = halves.length === 2 ? groupsOf(halves[1]) : [];
  if (!head || !tail) return null;
  if (halves.length === 1) return head.length === 8 ? head : null;
  const missing = 8 - head.length - tail.length;
  if (missing < 1) return null;
  return [...head, ...Array<number>(missing).fill(0), ...tail];
}

/** An IPv4 or IPv6 address (brackets and a zone id allowed), an IPv4-mapped one read as its IPv4; null otherwise. */
export function parseAddress(raw: string): Parsed | null {
  const text = raw.trim().replace(/^\[(.*)\]$/, "$1");
  const four = ipv4(text);
  if (four) return { v: 4, text: four.join("."), bytes: four };
  const groups = ipv6(text);
  if (!groups) return null;
  const mapped = groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff;
  if (mapped) {
    const bytes = [groups[6] >> 8, groups[6] & 0xff, groups[7] >> 8, groups[7] & 0xff];
    return { v: 4, text: bytes.join("."), bytes };
  }
  return { v: 6, groups };
}

/** Whether a parsed address is loopback: 127.0.0.0/8 or ::1. */
const isLoopback = (a: Parsed): boolean =>
  a.v === 4 ? a.bytes[0] === 127 : a.groups.slice(0, 7).every((g) => g === 0) && a.groups[7] === 1;

const slash64 = (groups: number[]) =>
  `${groups
    .slice(0, 4)
    .map((g) => g.toString(16))
    .join(":")}::/64`;

/** The /64 an IPv6 address belongs to, as `a:b:c:d::/64` (lowercase, no leading zeros); null if not IPv6. */
export function prefix64(raw: string): string | null {
  const a = parseAddress(raw);
  return a?.v === 6 ? slash64(a.groups) : null;
}

/** What a client is counted by: an IPv4 address as is, an IPv6 one as its /64; null when it does not parse. */
export function normaliseAddress(raw: string): string | null {
  const a = parseAddress(raw);
  if (!a) return null;
  return a.v === 4 ? a.text : slash64(a.groups);
}

/**
 * The client's normalised address: the peer's, or the `cf-connecting-ip` header's when `trustCf` is on and the peer is
 * loopback; null when the address to use is missing or does not parse (the caller refuses the request).
 */
export function clientAddressOf(peer: string | null, cfHeader: string | null, trustCf: boolean): string | null {
  const parsed = peer === null ? null : parseAddress(peer);
  if (!parsed) return null;
  if (trustCf && isLoopback(parsed)) return cfHeader === null ? null : normaliseAddress(cfHeader);
  return normaliseAddress(peer!);
}

const digest = (text: string) => createHash("sha256").update(text).digest();

/**
 * The normalised address a per-client limit may count, or null when there is no client to trust (the hardening of
 * 2026-11-17): a peer that is not loopback is itself; a loopback peer (behind the tunnel, every visitor) is never a
 * client, and stands for Cloudflare's `cf-connecting-ip` only when `trustCf` is on and the request carries the tunnel's
 * secret header (`x-brot-tunnel`, compared by digests) whenever a secret is set. On null a caller applies its global
 * limits alone, never one per-client bucket shared by every visitor.
 */
export function trustedClientOf(
  request: Request,
  peer: string | null,
  o: { trustCf?: boolean; tunnelSecret?: string | null },
): string | null {
  const parsed = peer === null ? null : parseAddress(peer);
  if (!parsed) return null;
  if (!isLoopback(parsed)) return normaliseAddress(peer!);
  const secret = o.tunnelSecret ?? null;
  const tunnel = secret === null || timingSafeEqual(digest(request.headers.get("x-brot-tunnel") ?? ""), digest(secret));
  const cf = request.headers.get("cf-connecting-ip");
  return o.trustCf === true && tunnel && cf !== null ? normaliseAddress(cf) : null;
}

/**
 * The network a normalised address belongs to, for the coarser limit (the review round): an IPv4 address's /24
 * (`a.b.c.0/24`), an IPv6 /64's /48 (`a:b:c::/48`).
 */
export function networkOf(normalised: string): string {
  if (!normalised.includes(":")) return `${normalised.split(".").slice(0, 3).join(".")}.0/24`;
  return `${normalised.split(":").slice(0, 3).join(":")}::/48`;
}

/** The key sent as `x-brot-client`: base64url of the salted HMAC of the normalised address, 32 characters. */
export const clientKeyOf = (address: string, salt: Uint8Array): string =>
  createHmac("sha256", salt).update(address).digest("base64url").slice(0, 32);
