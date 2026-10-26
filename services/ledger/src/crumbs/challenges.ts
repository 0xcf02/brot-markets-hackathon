/**
 * Purpose: how a wallet's owner proves it before its Crumbs are shown or redeemed (V5-PROGRAM-SPEC 1.0 §9.3, "visible
 *          to its owner only"; flows §3.10, "after a signed message"; Sprint 32): the ledger issues the exact text the
 *          wallet signs, in the Sign-In With Solana format (the domain first, so a wallet can tell a page that is not
 *          brot.markets; since the review), naming the wallet, the purpose (a read, or a redemption with its Crumbs),
 *          the cluster as the chain id, a random nonce, the issue and expiry times (5 minutes) and, as its request id,
 *          the ledger's own HMAC of all of it. Nothing is stored per wallet (the review: a stored challenge could be
 *          pushed out by someone asking for that wallet), so no one can lock a wallet out; the answer must be that very
 *          text, its tag the ledger's, unexpired, for the route's purpose and cluster, its nonce never used before
 *          (kept until it expires), and signed by that wallet (Ed25519 over its UTF-8 bytes). A nonce is spent on its
 *          first answer, kept or failed. The secret is random per process: a restart voids every challenge. And a rate
 *          limiter over sliding windows (crumbs/rules.ts), each key forgotten once its own window has passed, with a
 *          cap on the keys it keeps apart and a check that counts nothing. Holds no key that moves money and keeps
 *          nothing on disk.
 * Version: 0.3.0 (the third review: `room`, the overflow named per key; 0.2.0, the limiter's windows per key)
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { isAddress } from "@solana/kit";

import { signedBy } from "../records";
import { isoOf, timeOfIso } from "../statements/time";
import { CHALLENGE_SECONDS, CRUMBS_PER_VOUCHER, MESSAGE_DOMAIN, type Limit } from "./rules";

export type Purpose = "balance" | "redeem";
export type Challenge = { nonce: string; wallet: string; purpose: Purpose; crumbs: number | null; expiresAt: number };
/** An answered challenge, with the exact text its wallet signed. */
export type Answered = Challenge & { message: string };

const CHAIN_IDS: Record<string, string> = { devnet: "devnet", mainnet: "mainnet", local: "localnet" };
const statementOf = (c: Pick<Challenge, "purpose" | "crumbs">) =>
  c.purpose === "balance"
    ? "Show my Crumbs balance."
    : `Redeem ${c.crumbs} Crumbs for US$${(c.crumbs! / CRUMBS_PER_VOUCHER) * 2} of entry vouchers, valid 60 days once loaded.`;
const SHAPE = new RegExp(
  "^brot\\.markets wants you to sign in with your Solana account:\\n([1-9A-HJ-NP-Za-km-z]{32,44})\\n\\n" +
    "(Show my Crumbs balance\\.|Redeem ([1-9][0-9]{3,9}) Crumbs for US\\$[0-9]+ of entry vouchers, valid 60 days once loaded\\.)\\n\\n" +
    "URI: https://brot\\.markets\\nVersion: 1\\nChain ID: ([a-z]+)\\nNonce: ([0-9a-f]{32})\\n" +
    "Issued At: ([0-9T:Z-]{20})\\nExpiration Time: ([0-9T:Z-]{20})\\nRequest ID: ([0-9a-f]{64})$",
);

/** A request the challenges refuse: its reason stays on the server; the caller says only that it does not verify. */
export class NotVerified extends Error {
  override name = "NotVerified";
}

export function createChallenges(o: { cluster: string; now: () => number; secret?: Uint8Array }) {
  const secret = o.secret ?? randomBytes(32);
  const chainId = CHAIN_IDS[o.cluster] ?? o.cluster;
  const used = new Map<string, number>(); // nonce -> its expiry
  let sweptAt = o.now();
  const body = (c: Challenge, issuedAt: number) =>
    [
      ...[`${MESSAGE_DOMAIN} wants you to sign in with your Solana account:`, c.wallet, "", statementOf(c), ""],
      ...[`URI: https://${MESSAGE_DOMAIN}`, "Version: 1", `Chain ID: ${chainId}`, `Nonce: ${c.nonce}`],
      ...[`Issued At: ${isoOf(issuedAt)}`, `Expiration Time: ${isoOf(c.expiresAt)}`],
    ].join("\n");
  const tagOf = (text: string) => createHmac("sha256", secret).update(text).digest("hex");
  return {
    /** The exact text `wallet` signs for `purpose`. */
    issue(wallet: string, purpose: Purpose, crumbs: number | null = null): { message: string; expiresAt: number } {
      if (!isAddress(wallet)) throw new RangeError("not a wallet address");
      if (purpose === "redeem" && !(Number.isSafeInteger(crumbs) && crumbs! > 0 && crumbs! % CRUMBS_PER_VOUCHER === 0))
        throw new RangeError(`a redemption is a positive multiple of ${CRUMBS_PER_VOUCHER} Crumbs`);
      const now = o.now();
      const c: Challenge = {
        ...{ nonce: randomBytes(16).toString("hex"), wallet, purpose },
        ...{ crumbs: purpose === "redeem" ? crumbs : null, expiresAt: now + CHALLENGE_SECONDS },
      };
      const text = body(c, now);
      return { message: `${text}\nRequest ID: ${tagOf(text)}`, expiresAt: c.expiresAt };
    },
    /** The challenge `message` answers, once every check holds; throws `NotVerified` otherwise. */
    async answer(message: string, signature: string, purpose: Purpose): Promise<Answered> {
      const m = SHAPE.exec(message);
      if (m === null) throw new NotVerified("not the shape of an issued text");
      const [, wallet, , crumbsText, chain, nonce, issuedText, expiresText, tag] = m;
      const text = message.slice(0, message.lastIndexOf("\nRequest ID: "));
      const [given, mine] = [Buffer.from(tag!, "hex"), Buffer.from(tagOf(text), "hex")];
      if (given.length !== mine.length || !timingSafeEqual(given, mine)) throw new NotVerified("not issued here");
      let [issuedAt, expiresAt] = [0, 0];
      try {
        [issuedAt, expiresAt] = [timeOfIso(issuedText!), timeOfIso(expiresText!)];
      } catch {
        throw new NotVerified("not a time");
      }
      const c: Challenge = {
        ...{ nonce: nonce!, wallet: wallet!, purpose: crumbsText === undefined ? "balance" : "redeem" },
        ...{ crumbs: crumbsText === undefined ? null : Number(crumbsText), expiresAt },
      };
      if (body(c, issuedAt) !== text) throw new NotVerified("not the canonical text");
      if (chain !== chainId || c.purpose !== purpose) throw new NotVerified("another cluster or purpose");
      const now = o.now();
      if (now - sweptAt >= 10) {
        // Expired nonces leave at most every 10 s, not on each answer; an expired text is refused before this anyway.
        for (const [k, until] of used) if (until <= now) used.delete(k);
        sweptAt = now;
      }
      if (c.expiresAt <= now) throw new NotVerified("the challenge expired");
      if (used.has(c.nonce)) throw new NotVerified("the nonce was used");
      used.set(c.nonce, c.expiresAt); // tried once, whatever comes next
      if (!(await signedBy({ message, signer: c.wallet, signature }))) throw new NotVerified("the signature");
      return { ...c, message };
    },
  };
}

/**
 * A rate limiter over sliding windows: `take` answers whether one more fits under `limit` for `key`, and counts it;
 * `room` answers the same without counting, so a caller can check two limits before it counts either. Each key keeps
 * its own window and leaves memory once that window has passed, swept at most once a minute so no request pays for a
 * scan (the second review); past `maxKeys` live keys, a new key counts in the bucket `overflow` names for it (the
 * routes hash a client name into one of many, the third review), so a flood of new names neither grows the map
 * without bound nor slows a request.
 */
export function createLimiter(now: () => number, o: { maxKeys?: number; overflow?: (key: string) => string } = {}) {
  const hits = new Map<string, { seconds: number; times: number[] }>();
  let sweptAt = now();
  const keyOf = (key: string) =>
    hits.has(key) || hits.size < (o.maxKeys ?? Infinity) || o.overflow === undefined ? key : o.overflow(key);
  const recent = (key: string, limit: Limit, t: number) =>
    (hits.get(key)?.times ?? []).filter((x) => x > t - limit.seconds);
  return {
    take(key: string, limit: Limit): boolean {
      const t = now();
      if (t - sweptAt >= 60) {
        for (const [k, e] of hits) if ((e.times.at(-1) ?? 0) <= t - e.seconds) hits.delete(k);
        sweptAt = t;
      }
      const k = keyOf(key);
      const times = recent(k, limit, t);
      const fits = times.length < limit.count;
      if (fits) times.push(t);
      hits.set(k, { seconds: limit.seconds, times });
      return fits;
    },
    room: (key: string, limit: Limit): boolean => recent(keyOf(key), limit, now()).length < limit.count,
    /** The keys kept now (a test's view). */
    get size() {
      return hits.size;
    },
  };
}
