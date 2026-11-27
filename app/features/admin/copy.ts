/**
 * Purpose: the admin panel's words (English, as the site's per L-01; D-m vocabulary: campaign, entry, baker, creator,
 *          pot): the top bar's button, the sign-in page and its failures, the shell, and the planned sections. Since the
 *          security hardening, a rate limit's refusal says how long to wait.
 * Version: 0.1.2 (the sign-in's rate limit and body ceiling in words)
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19); security hardening, 2026-11-17
 */
export const ADMIN = {
  button: "Admin",
  title: "Team panel",
  signIn: {
    title: "Team sign-in",
    intro:
      "The panel opens for the team's wallets only. Signing proves you hold this wallet: it moves no SOL and approves no transaction.",
    connect: "Connect a team wallet",
    notOnTeam: "This wallet is not on the team's list. Switch to a team wallet in your wallet app.",
    sign: (short: string) => `Sign in with ${short}`,
    steps: { asking: "Preparing the message…", signing: "Sign the message in your wallet…", checking: "Checking…" },
    cannotSign:
      "This wallet cannot sign messages. A Ledger behind a browser wallet usually cannot: use a hot team key.",
    off: "The team panel is not configured on this server.",
    failed: "The sign-in failed. Try again.",
    refused: "The wallet refused to sign.",
  },
  shell: {
    signedInAs: "Signed in",
    as: "as",
    until: (time: string) => `until ${time}`,
    signOut: "Sign out",
    nav: "Team panel",
    newTab: "(opens in a new tab)",
  },
  planned: {
    badge: "Sprint 23",
    title: (name: string) => `${name}: planned`,
    body: "This section arrives with Levain, the partner programme for BDs and KOLs with its credit system, in Sprint 23. Nothing here reads or writes anything yet.",
  },
} as const;

/** Each refusal code of /admin/auth/* in plain words; anything else is the generic failure. */
export const SIGN_IN_FAILURES: Record<string, string> = {
  admin_off: ADMIN.signIn.off,
  not_on_team: ADMIN.signIn.notOnTeam,
  cross_origin: "Sign in from the site's own page.",
  challenge_expired: "The sign-in request expired. Try again.",
  challenge_used: "That sign-in request was already used. Try again.",
  bad_signature: "The signature did not match this wallet. Try again.",
  body_too_large: "The sign-in request was refused as too large. Reload the page and try again.",
};

/** A refusal in words: a rate limit says how long to wait (its Retry-After, in seconds), the rest from the table. */
export function signInFailure(code: string, retryAfter: string | null): string {
  if (code !== "rate_limited") return SIGN_IN_FAILURES[code] ?? ADMIN.signIn.failed;
  const seconds = retryAfter !== null && /^\d{1,5}$/.test(retryAfter.trim()) ? Number(retryAfter.trim()) : null;
  const wait = seconds === null ? "a minute" : seconds === 1 ? "1 second" : `${seconds} seconds`;
  return `Too many sign-in attempts from here or in all. Wait ${wait} and try again.`;
}
