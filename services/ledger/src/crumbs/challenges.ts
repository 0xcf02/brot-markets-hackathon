/**
 * Purpose: how a wallet's owner proves it before its Crumbs are shown or redeemed (V5-PROGRAM-SPEC 1.0 §9.3, "visible
 *          to its owner only"; flows §3.10, "after a signed message"; Sprint 32): the ledger issues a challenge, the
 *          exact text the wallet signs, bound to a random nonce it keeps in memory, to the wallet, the purpose (a read or
 *          a redemption, with its Crumbs), the cluster and the domain, and expiring after 5 minutes; the answer must be
 *          that very text, signed by that wallet (Ed25519 over its UTF-8 bytes), before it expires, and a challenge is
 *          tried once: kept or failed, it is gone. So a signature never serves another wallet, purpose, cluster or a
 *          second request, and a captured one is worth nothing. At most five live challenges per wallet, a new one
 *          dropping the oldest, so no one can lock a wallet out. And a rate limiter over windows (crumbs/rules.ts).
 *          Holds no key and keeps nothing on disk; a restart drops every challenge.
 * Version: 0.0.1
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */
import { randomBytes } from "node:crypto";
import { isAddress } from "@solana/kit";

import { signedBy } from "../records";
import { isoOf } from "../statements/time";
import { CHALLENGE_SECONDS, CHALLENGES_PER_WALLET, CRUMBS_PER_VOUCHER, MESSAGE_DOMAIN, type Limit } from "./rules";

export type Purpose = "balance" | "redeem";
export type Challenge = {
  nonce: string;
  wallet: string;
  purpose: Purpose;
  crumbs: number | null;
  message: string;
  expiresAt: number;
};

const TITLES: Record<Purpose, string> = {
  balance: "Brot Markets: show my Crumbs balance",
  redeem: "Brot Markets: redeem my Crumbs for an entry voucher",
};

/** The exact text the wallet signs. */
export function messageOf(c: Omit<Challenge, "message">, cluster: string): string {
  const redeem =
    c.purpose === "redeem"
      ? [`Crumbs: ${c.crumbs}`, `Voucher: US$${(c.crumbs! / CRUMBS_PER_VOUCHER) * 2}, valid 60 days once loaded`]
      : [];
  return [
    ...[TITLES[c.purpose], `Domain: ${MESSAGE_DOMAIN}`, `Wallet: ${c.wallet}`, ...redeem, `Cluster: ${cluster}`],
    ...[`Nonce: ${c.nonce}`, `Expires at: ${isoOf(c.expiresAt)}`],
  ].join("\n");
}

/** A request the challenges refuse: its reason stays on the server; the caller says only that it does not verify. */
export class NotVerified extends Error {
  override name = "NotVerified";
}

export function createChallenges(o: { cluster: string; now: () => number; nonce?: () => string }) {
  const live = new Map<string, Challenge>();
  const nonce = o.nonce ?? (() => randomBytes(16).toString("hex"));
  const sweep = () => {
    for (const [k, c] of live) if (c.expiresAt <= o.now()) live.delete(k);
  };
  return {
    issue(wallet: string, purpose: Purpose, crumbs: number | null = null): Challenge {
      if (!isAddress(wallet)) throw new RangeError("not a wallet address");
      if (purpose === "redeem" && !(Number.isSafeInteger(crumbs) && crumbs! > 0 && crumbs! % CRUMBS_PER_VOUCHER === 0))
        throw new RangeError(`a redemption is a positive multiple of ${CRUMBS_PER_VOUCHER} Crumbs`);
      sweep();
      const mine = [...live.values()].filter((c) => c.wallet === wallet).sort((a, b) => a.expiresAt - b.expiresAt);
      for (const old of mine.slice(0, Math.max(0, mine.length - CHALLENGES_PER_WALLET + 1))) live.delete(old.nonce);
      const base = { nonce: nonce(), wallet, purpose, crumbs: purpose === "redeem" ? crumbs : null };
      const c = { ...base, expiresAt: o.now() + CHALLENGE_SECONDS };
      const challenge = { ...c, message: messageOf(c, o.cluster) };
      live.set(challenge.nonce, challenge);
      return challenge;
    },
    /** The challenge `message` answers, once its signature verifies; throws `NotVerified` otherwise. */
    async answer(message: string, signature: string, purpose: Purpose): Promise<Challenge> {
      const line = message.split("\n").find((l) => l.startsWith("Nonce: "));
      const c = line === undefined ? undefined : live.get(line.slice("Nonce: ".length));
      if (c === undefined) throw new NotVerified("no live challenge names this nonce");
      live.delete(c.nonce); // tried once, whatever comes next
      if (c.expiresAt <= o.now()) throw new NotVerified("the challenge expired");
      if (c.message !== message || c.purpose !== purpose) throw new NotVerified("not the text that was issued");
      if (!(await signedBy({ message, signer: c.wallet, signature }))) throw new NotVerified("the signature");
      return c;
    },
    get size() {
      sweep();
      return live.size;
    },
  };
}

/** A rate limiter over sliding windows: `take` answers whether one more fits under `limit` for `key`, and counts it. */
export function createLimiter(now: () => number) {
  const hits = new Map<string, number[]>();
  return {
    take(key: string, limit: Limit): boolean {
      const since = now() - limit.seconds;
      if (hits.size > 50_000) for (const [k, list] of hits) if ((list.at(-1) ?? 0) <= since) hits.delete(k);
      const kept = (hits.get(key) ?? []).filter((t) => t > since);
      if (kept.length >= limit.count) {
        hits.set(key, kept);
        return false;
      }
      kept.push(now());
      hits.set(key, kept);
      return true;
    },
  };
}
