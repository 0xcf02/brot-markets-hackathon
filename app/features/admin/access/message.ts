/**
 * Purpose: the text a team wallet signs to open the admin panel, in the Sign-In With Solana layout (the domain, "wants
 *          you to sign in with your Solana account:", the address, a statement, then URI, Version, Chain ID, Nonce,
 *          Issued At and Expiration Time), so a wallet that reads the layout can warn when a page on another domain
 *          asks for it. The server writes it from the challenge it sealed (sign-in.ts) and checks the signature over
 *          its own copy, never over text the browser sends back.
 *          Since Sprint 33 the statement no longer says "read-only": the panel writes, each change signed on its own.
 * Version: 0.1.1 (Sprint 33: the statement)
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19); 33
 */

export type SignInFields = {
  /** The site's origin, `https://brot.markets` (ADMIN_ORIGIN); its host is the message's domain. */
  origin: string;
  /** The path the panel is served under, with the base path: `/dev0x/admin`. */
  path: string;
  wallet: string;
  /** The cluster's Sign-In With Solana name: `devnet`, `testnet` or `mainnet`. */
  chain: string;
  nonce: string;
  /** Unix seconds. */
  issuedAt: number;
  expiresAt: number;
};

/** What signing says, in the wallet's own window: it opens a view, and moves nothing. */
export const SIGN_IN_STATEMENT =
  "Sign in to the Brot Markets team panel. Signing in moves no SOL and approves no transaction: every change asks your wallet for its own signature.";

/** The cluster's name in the message, from the site's `NEXT_PUBLIC_CLUSTER`. */
export const chainOf = (cluster: string): string => (cluster === "mainnet-beta" ? "mainnet" : cluster);

const iso = (seconds: number) => new Date(seconds * 1_000).toISOString();

export function signInMessage(f: SignInFields): string {
  return [
    `${new URL(f.origin).host} wants you to sign in with your Solana account:`,
    f.wallet,
    "",
    SIGN_IN_STATEMENT,
    "",
    `URI: ${f.origin}${f.path}`,
    "Version: 1",
    `Chain ID: ${f.chain}`,
    `Nonce: ${f.nonce}`,
    `Issued At: ${iso(f.issuedAt)}`,
    `Expiration Time: ${iso(f.expiresAt)}`,
  ].join("\n");
}
