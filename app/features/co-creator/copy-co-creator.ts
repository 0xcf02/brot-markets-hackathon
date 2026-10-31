/**
 * Purpose: the words of the co-creator opening (path B; V5-PROGRAM-SPEC section 5.14, Sprint 37b): a project pays the
 *          campaign's tier and names a KOL as its co-creator; both sign the same opening, the KOL's part of the creator
 *          share 70% by default and changed only by preparing it again, which both then read before signing. Nothing
 *          about either signer is kept by Brot: the half-signed opening travels in the link itself. [PROP] wording.
 * Version: 0.0.1
 * Sprint:  37b (the co-creator opening, switched off)
 */

export const CO_FIELDS = {
  toggle: "Open with a co-creator",
  toggleNote:
    "A project opens and pays the campaign; a creator it names (a KOL) signs too and takes a part of the creator share.",
  address: "Co-creator's wallet",
  bps: "Co-creator's part of the creator share (basis points)",
  split: (kol: string, project: string) => `The co-creator takes ${kol}% of the creator share, you keep ${project}%.`,
  badAddress: "Type the co-creator's wallet address.",
  badBps: "A whole number from 0 to 10,000 (10,000 is all of the creator share).",
} as const;

export const CO_FLOW = {
  start: "Prepare for the co-creator",
  step1: "1. Your signing slot: a small account of yours that keeps the opening valid until the co-creator signs.",
  create: (sol: string) => `Create it (${sol} SOL of rent, back when you close it)`,
  advance: "Renew it: any opening you prepared before can no longer be signed",
  step2: "2. Sign the opening, then send the link to the co-creator.",
  prepare: "Prepare the opening",
  sign: "Sign it in your wallet",
  link: "Send this link to the co-creator. It carries the opening you signed; Brot keeps no copy of it.",
  copy: "Copy the link",
  copied: "Copied",
  waiting: "Once the co-creator signs, the campaign opens. Renewing your signing slot cancels this link.",
  close: (sol: string) => `Close your signing slot and get its ${sol} SOL back`,
} as const;

export const CO_PAGE = {
  title: "Sign as co-creator",
  lead: "A project prepared this campaign and named your wallet as its co-creator. Read what you sign: it is read from the very bytes of the opening.",
  noLink: "This page opens from a co-creator link. The link holds the opening the project signed; nothing else is needed.",
  badLink: "This link does not hold an opening this site can read. Ask the project for a new one.",
  connect: "Connect the wallet the project named.",
  checking: "Reading the opening and checking it on the chain…",
  replaced: "This opening can no longer be signed: the project renewed its signing slot, or the campaign already opened.",
  unsigned: "The project's signature does not match these bytes: do not sign. Ask the project for a new link.",
  notYou: "This opening names another wallet as co-creator, or would take something from yours: do not sign.",
  refused: (why: string) => `The program would refuse this opening now: ${why}`,
  ok: "Everything checks: nothing leaves your wallet, and the campaign opens when you sign.",
  sign: "Sign and open the campaign",
  done: "The campaign is open.",
  failed: "The opening did not go in. Nothing was taken from your wallet.",
} as const;
