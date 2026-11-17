/**
 * Purpose: the powers table (BR-41), read on the server when the site is built from content/powers.md and parsed into
 *          blocks (markdown.ts). Its keys table must name every role the page checks against the chain, each with one
 *          or more base58 addresses (one row per key: v5's three team keys); anything else fails the build, so the
 *          page never publishes a table that lost a key. Since v5 the roles are the program's upgrade authority, the
 *          config's admin, fee recipient and team keys, and its three role keys.
 * Version: 0.2.0 (v5: the three role keys, several keys to a role; 0.1.0, Sprint 13)
 * Sprint:  13 (site: ranking, notices and copy); security hardening, 2026-11-17
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { contentDir } from "../../lib/content";
import { parseMarkdown, publishedKeys, type Block } from "./markdown";

export const ROLES = [
  "Upgrade authority",
  "Admin",
  "Fee recipient",
  "Team key",
  "Credits authority",
  "House opener",
  "Voucher authority",
] as const;
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export type Powers = { blocks: Block[]; keys: Record<string, string[]> };

export function loadPowers(file: string = join(contentDir(), "powers.md")): Powers {
  return parsePowers(readFileSync(file, "utf8"));
}

/** The parsed table, or a thrown error naming the role whose address is missing or malformed. */
export function parsePowers(text: string): Powers {
  const blocks = parseMarkdown(text);
  const keys = publishedKeys(blocks);
  for (const role of ROLES) {
    const addresses = keys[role] ?? [];
    if (addresses.length === 0 || !addresses.every((a) => BASE58.test(a)))
      throw new Error(`content/powers.md: the keys table has no address for ${role}`);
  }
  return { blocks, keys };
}
