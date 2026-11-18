/**
 * Purpose: who a sign-in request comes from, for its rate limit only (rate-limit.ts): Cloudflare's `cf-connecting-ip`,
 *          which the edge sets on every visit and brot-v5-front passes on unchanged (scripts/vps/v5-front.ts), normalised
 *          as the read API does (services/api/src/client-key.ts): an IPv4 address as is, an IPv4-mapped IPv6 address as
 *          its IPv4, any other IPv6 address by its /64 (one household or one server is one client). No header, or one
 *          that is not an address, is no client: the global limit alone applies. `x-forwarded-for` is never read, since
 *          a browser can write it. The address stays in memory, never in a log.
 * Version: 0.1.0
 * Sprint:  security hardening, 2026-11-17
 */

const OCTET = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;
const GROUP = /^[0-9a-f]{1,4}$/;

function ipv4(text: string): number[] | null {
  const parts = text.split(".");
  return parts.length === 4 && parts.every((p) => OCTET.test(p)) ? parts.map(Number) : null;
}

/** The eight 16-bit groups of an IPv6 address (`::` expanded, a dotted IPv4 tail read as two groups), or null. */
function ipv6(text: string): number[] | null {
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const groupsOf = (part: string): number[] | null => {
    if (part === "") return [];
    const out: number[] = [];
    const pieces = part.split(":");
    for (const [i, piece] of pieces.entries()) {
      const four = i === pieces.length - 1 && piece.includes(".") ? ipv4(piece) : null;
      if (four) out.push((four[0] << 8) | four[1], (four[2] << 8) | four[3]);
      else if (GROUP.test(piece)) out.push(parseInt(piece, 16));
      else return null;
    }
    return out;
  };
  const head = groupsOf(halves[0]);
  const tail = halves.length === 2 ? groupsOf(halves[1]) : [];
  if (!head || !tail) return null;
  if (halves.length === 1) return head.length === 8 ? head : null;
  const missing = 8 - head.length - tail.length;
  return missing < 1 ? null : [...head, ...Array<number>(missing).fill(0), ...tail];
}

/** A client's key from an address: IPv4 as is, IPv4-mapped as its IPv4, other IPv6 as `a:b:c:d::/64`; else null. */
export function clientOfAddress(raw: string): string | null {
  const text = raw
    .trim()
    .toLowerCase()
    .replace(/^\[(.*)\]$/, "$1")
    .replace(/%.*$/, "");
  const four = ipv4(text);
  if (four) return four.join(".");
  if (!text.includes(":")) return null;
  const groups = ipv6(text);
  if (!groups) return null;
  if (groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff)
    return [groups[6] >> 8, groups[6] & 0xff, groups[7] >> 8, groups[7] & 0xff].join(".");
  return `${groups
    .slice(0, 4)
    .map((g) => g.toString(16))
    .join(":")}::/64`;
}

/** The request's client, from `cf-connecting-ip` only; null without one. */
export const clientOf = (request: Request): string | null => {
  const header = request.headers.get("cf-connecting-ip");
  return header === null ? null : clientOfAddress(header);
};
