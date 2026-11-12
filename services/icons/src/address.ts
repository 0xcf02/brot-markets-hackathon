/**
 * Purpose: which network addresses the icon service may connect to (Sprint 43 §7.2, item 3, "Address"): public ones
 *          only. IPv4 refuses this host (0/8), private (10/8, 172.16/12, 192.168/16), loopback (127/8), link-local
 *          (169.254/16), CGNAT (100.64/10), the IETF and benchmark blocks (192.0.0/24, 198.18/15), the documentation
 *          ranges (192.0.2/24, 198.51.100/24, 203.0.113/24), the old 6to4 relay (192.88.99/24), multicast (224/4) and
 *          the reserved and broadcast block (240/4). IPv6 allows only global unicast (2000::/3), and of it refuses the
 *          documentation range (2001:db8::/32), Teredo (2001::/32) and 6to4 (2002::/16), which carry an IPv4 address
 *          inside; anything else (loopback, unspecified, unique-local fc00::/7, link-local fe80::/10, multicast ff00::/8,
 *          NAT64 64:ff9b::/96) is refused by not being global. An IPv4-mapped IPv6 address (::ffff:a.b.c.d) is judged
 *          as its IPv4. Pure.
 * Version: 0.1.0
 * Sprint:  43 (the token beside its ticker)
 */
import { BlockList, isIP } from "node:net";

const REFUSED_V4: readonly [string, number][] = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
];
const REFUSED_V6: readonly [string, number][] = [
  ["2001:db8::", 32],
  ["2001::", 32],
  ["2002::", 16],
];

const refused4 = new BlockList();
for (const [net, bits] of REFUSED_V4) refused4.addSubnet(net, bits, "ipv4");
const global6 = new BlockList();
global6.addSubnet("2000::", 3, "ipv6");
const refused6 = new BlockList();
for (const [net, bits] of REFUSED_V6) refused6.addSubnet(net, bits, "ipv6");

/** The IPv4 inside an IPv4-mapped IPv6 address (`::ffff:a.b.c.d`, in any spelling), or null. The URL parser writes an
 *  IPv6 host in its one canonical form (`[::ffff:7f00:1]`), so only that form needs matching. */
function mappedV4(text: string): string | null {
  let host: string;
  try {
    host = new URL(`http://[${text}]/`).hostname;
  } catch {
    return null;
  }
  const hex = host.match(/^\[::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})\]$/);
  if (!hex) return null;
  const [hi, lo] = [parseInt(hex[1], 16), parseInt(hex[2], 16)];
  return [hi >> 8, hi & 255, lo >> 8, lo & 255].join(".");
}

/** True when `address` (an IP literal, no brackets, no zone) is one the service may connect to. */
export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !refused4.check(address, "ipv4");
  if (family !== 6) return false;
  const v4 = mappedV4(address);
  if (v4 !== null) return isPublicAddress(v4);
  return global6.check(address, "ipv6") && !refused6.check(address, "ipv6");
}
