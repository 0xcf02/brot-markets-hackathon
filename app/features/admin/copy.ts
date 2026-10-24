/**
 * Purpose: the admin panel's words (English, as the site's per L-01; D-m vocabulary: campaign, entry, baker, creator,
 *          pot): the top bar's button, the sign-in page and its failures, the shell, and the planned sections.
 * Version: 0.1.1
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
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
};
