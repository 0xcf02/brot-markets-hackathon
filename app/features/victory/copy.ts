/**
 * Purpose: the Victory Screen's texts, in one place, in the founder's redesign's words (2026-11-13): the dialog (hero,
 *          receipt, campaign link), the share panel (formats, chips, actions and what each action did), the win
 *          notification and Baked's lines in the bubble. The campaign link says "Price campaign", in the site's words
 *          (`copy-vocabulary.test.ts`), where the design used a word the site never says.
 * Version: 0.4.0 (the paste step's words gone with the link preview; 0.3.0, the step; 0.2.0, the redesign's words)
 * Sprint:  outside the roadmap (the Victory Screen, Brioche card #100)
 */
import type { Show } from "./card-layout";

export const LINES = ["called it. not bad.", "fine. you were right.", "the chain agrees with you. annoying."] as const;

export const WIN = {
  title: "Your win",
  paid: "Paid to your wallet",
  called: "You called it.",
  yourEntry: (entered: string) => `your ${entered} entry`,
  whatYouPutIn: "what you put in",
  artAlt: (coin: string) =>
    `Baked, the Brot mascot, in a sack of flour, handing out ${coin} coins to cheering little loaves`,
  putIn: "You put in",
  turbo: (v: string) => `Turbo ${v}`,
  voucher: (v: string) => `voucher ${v}`,
  cameBack: "Came back",
  inclTurbo: (v: string) => `incl. Turbo ${v}`,
  pot: "The pot",
  won: (side: string, day: string) => `${side} won · ${day}`,
  campaignHint: (kind: string) => `${kind} campaign · see how it settled`,
  /** [PROP, Sprint 52] A pot is not called a campaign: its tile hint is the question's kind alone. */
  potHint: (kind: string) => `${kind} · see how it settled`,
  see: "See your win",
  toastTitle: (net: string) => `You won ${net}`,
  toastText: (multiple: string, question: string) => `${multiple} what you put in · ${question}`,
};

export const SHARE = {
  title: "Share your win",
  format: "Image format",
  formats: [
    { id: "wide", label: "For X" },
    { id: "square", label: "Square" },
  ],
  legend: "On the image — the multiple is always on it, your wallet address never is.",
  chips: (): { key: keyof Show; label: string; solOnly?: boolean }[] => [
    { key: "question", label: "Campaign question" },
    { key: "amount", label: "Amount won" },
    { key: "usd", label: "Value in US$", solOnly: true },
    { key: "entry", label: "What you put in" },
  ],
  postText: "The post text",
  postX: "Post on X",
  save: "Save image",
  copyLink: "Copy link",
  copied: "Copied ✓",
  preview: "Preview of the image",
  noImage: "This browser could not draw the image.",
  linkNotCopied: "The browser did not allow the copy.",
};

/** The X post: it follows the chips, so nothing hidden on the image is in the text. */
export function postText(
  card: { net: string; multiple: string; question: string; outcome: string; outcomeWord?: string },
  show: Show,
  url: string,
): string {
  const amount = show.amount ? ` (${card.net})` : "";
  const on = show.question ? ` on “${card.question}” ${card.outcomeWord ?? card.outcome}` : "";
  return `Called it on Brot Markets — ${card.multiple} my entry${amount}${on}.\nSettled by the chain, not by an opinion.\n${url}`;
}
