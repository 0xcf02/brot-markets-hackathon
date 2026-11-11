/**
 * Purpose: the Build log tab's words (the panel is in English): the title and line, the refusals of its one write, the
 *          form's labels and hints (which figures come from the chain and which the team types), and what each share
 *          button does, since neither X nor Instagram lets a web page attach an image to a post by itself.
 * Version: 0.1.0
 * Sprint:  the build log (outside the roadmap; asked by Lucas on 2026-11-06)
 */
export const BUILD_LOG = {
  title: "Build log",
  intro: "The weekly public card for #buildinpublic: fill the week, check the card, share it.",
  chainNote: "Bakers and campaigns come from the indexer when the page opens; check them before you save.",
  chainMissing: "The indexer did not answer, so bakers and campaigns start empty: type them.",
  storeOff: "The log cannot be stored on this server (BUILD_LOG_DIR or the unit's state directory).",
  storeDown: "The saved weeks could not be read. Nothing is lost on the page; tell the CTO before saving.",
  saved: (by: string, at: string) => `Saved by ${by} at ${at} UTC.`,
  unsaved: "Not saved yet.",
};

export const FIELDS = {
  week: "Week number",
  starts: "Monday (UTC)",
  bakers: "Bakers in the beta",
  campaigns: "Campaigns opened",
  talking: "Partner projects in talks",
  confirmed: "Partner projects confirmed",
  discord: "Discord members",
  x: "X followers",
  waitlist: "Waitlist sign-ups",
  bugsFixed: "Bugs fixed this week",
  releases: "Releases (one per line, 1 to 3)",
  bugs: "Main bugs fixed (one per line, 1 to 3)",
};

export const SHARE = {
  save: "Save week",
  saving: "Saving…",
  x: "Post on X",
  xHint: "Copies the card and opens X with the text; paste the image (Ctrl+V) before posting.",
  instagram: "Instagram",
  instagramPhone: "Opens the share sheet with the card and the text: pick Instagram.",
  instagramDesktop: "Downloads the card and copies the caption; post it from the phone.",
  download: "Download PNG",
  copyCaption: "Copy caption",
  copied: "Copied",
  captionNotCopied: "The browser did not allow the copy: select the caption below and copy it.",
  noClipboard: "The browser did not allow the copy: the card was downloaded instead.",
  notReady: "The card is still being drawn.",
};

export const REFUSALS = {
  admin_off: "The team panel is not configured on this server.",
  cross_origin: "Only the panel's own pages may save the build log.",
  signed_out: "Your session ended. Sign in again.",
  invalid: "That week is not valid.",
  store_off: "The build log has no folder on this server (BUILD_LOG_DIR).",
  store_down: "The build log could not be saved. Try again in a minute.",
} as const;

export const NETWORK_FAILURE = "The request did not reach the server. Check the connection and try again.";
