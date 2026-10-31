/**
 * Purpose: the words of the co-creator opening (path B; V5-PROGRAM-SPEC section 5.14, Sprint 37b): a project pays the
 *          campaign's tier and names a creator who signs too (its co-creator); both sign the same opening, the
 *          co-creator's part of the creator share 70% by default. The co-creator signs it or leaves it: a different
 *          split is a new link from the project [FD 2026-10-31, Ronaldo; to review with the partners]. Nothing about
 *          either signer is kept by Brot: the half-signed opening travels in the link itself. [PROP] wording.
 * Version: 0.1.0 (the fix round: the split in %, the live link, the shape's words)
 * Sprint:  37b (the co-creator opening, switched off)
 */

export const CO_FIELDS = {
  toggle: "Open with a co-creator",
  toggleNote:
    "You open and pay the campaign; a creator you name signs too and takes a part of the creator share, which is set here: to change it later, you prepare a new opening.",
  address: "Co-creator's wallet",
  pct: "Co-creator's part of the creator share (%)",
  split: (kol: string, project: string) => `The co-creator takes ${kol}% of the creator share, you keep ${project}%.`,
  badAddress: "Type the co-creator's wallet address.",
  badPct: "A percentage from 0 to 100, with at most two decimals (100 is all of the creator share).",
} as const;

export const CO_FLOW = {
  step1: "1. Your signing slot: a small account of yours that keeps the opening valid until the co-creator signs.",
  create: (sol: string) => `Create it (${sol} SOL of rent, back when you close it)`,
  advance: "Renew it: any opening you prepared before can no longer be signed",
  live: "While your signing slot exists, an opening you signed and sent may still be signed by its co-creator. Renew the slot to cancel every link you sent before.",
  step2: "2. Prepare the opening, read it, sign it, then send the link to the co-creator.",
  prepare: "Prepare the opening",
  sign: "Sign it in your wallet",
  link: "Send this link to the co-creator, in a private message. It carries the opening you signed; Brot keeps no copy of it. If it leaks, renew your signing slot.",
  copy: "Copy the link",
  copied: "Copied",
  waiting: "Once the co-creator signs, the campaign opens. Renewing your signing slot cancels this link.",
  close: (sol: string) => `Close your signing slot and get its ${sol} SOL back`,
  walletChanged: "Your wallet changed the transaction before signing it: no link was made. Prepare it again.",
  noDeploy: "This page does not know which program deploy it was built for, so it signs nothing.",
} as const;

export const CO_PAGE = {
  title: "Sign as co-creator",
  lead: "A project prepared this campaign and named your wallet as its co-creator. Read what you sign: it is read from the very bytes of the opening.",
  split: (kol: string, project: string) =>
    `You take ${kol}% of the campaign's creator share, the project ${project}%. To change it, ask the project for a new link: this one can only be signed as it is, or left.`,
  live: "This opening stays signable until it lands or the project renews its signing slot.",
  badLink: "This link does not hold an opening this site can read. Ask the project for a new one.",
  connect: "Connect the wallet the project named.",
  checking: "Reading the opening and checking it on the chain…",
  replaced: "This opening can no longer be signed: the project renewed its signing slot, or the campaign already opened.",
  unsigned: "The project's signature does not match these bytes: do not sign. Ask the project for a new link.",
  notYou: "This is not one opening that names your wallet as its co-creator, and nothing else: do not sign.",
  tooLate: "This opening would land too close to its deadline or its entries' close: do not sign. Ask the project for a new link.",
  refused: (why: string) => `The program would refuse this opening now: ${why}`,
  ok: "Everything checks: this is one opening naming you as co-creator, nothing leaves your wallet, and the campaign opens when you sign.",
  sign: "Sign and open the campaign",
  done: "The campaign is open.",
  failed: "The opening did not go in. Nothing was taken from your wallet.",
  walletChanged: "Your wallet changed the transaction before signing it: nothing was sent.",
  noDeploy: "This page does not know which program deploy it was built for, so it signs nothing.",
} as const;
