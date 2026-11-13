/**
 * Purpose: the Victory Screen's texts, in one place: the dialog (hero, facts, campaign link), the share panel (formats,
 *          switches, actions and what each action did), the win notification and Baked's lines in the bubble.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (the Victory Screen, Brioche card #100)
 */
import type { Show } from "./card-layout";

export const LINES = ["called it. not bad.", "fine. you were right.", "the chain agrees with you. annoying."] as const;

export const WIN = {
  title: "Your win",
  called: "You called it.",
  whatYouPutIn: "what you put in",
  artAlt: (coin: string) => `Baked, the Brot mascot, in a sack of flour, handing out ${coin} coins to cheering little loaves`,
  putIn: "You put in",
  on: "on",
  cameBack: "Came back to you",
  pot: "The pot",
  won: (side: string, day: string) => `${side} won · ${day}`,
  inclTurbo: (v: string) => `incl. Turbo ${v}`,
  inclVoucher: (v: string) => `incl. voucher ${v}`,
  campaignHint: "back to the campaign and its proof",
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
  legend: "On the image",
  fixed: (multiple: string) => `The multiple (${multiple}) is always on it. Your wallet address never is.`,
  switches: (money: string): { key: keyof Show; title: string; hint: string; solOnly?: boolean }[] => [
    { key: "question", title: "Campaign question", hint: "The question and its result" },
    { key: "amount", title: `Amount won in ${money}`, hint: "What came back minus what you put in" },
    { key: "usd", title: "Value in US$", hint: "Display only, at the SOL price now", solOnly: true },
    { key: "entry", title: "What you put in", hint: "Your entry, Turbo included" },
  ],
  postText: "The post text",
  postX: "Post on X",
  save: "Save image",
  copyLink: "Copy link",
  preview: "Preview of the image",
  drawing: "Drawing the image…",
  noImage: "This browser could not draw the image.",
  xHint: "The image is on your clipboard: paste it in the post.",
  xSaved: "The image was saved: attach it to the post.",
  shared: "Shared.",
  linkCopied: "Link copied.",
  linkNotCopied: "The browser did not allow the copy.",
};

/** The X post: it follows the switches, so nothing hidden on the image is in the text. */
export function postText(
  card: { net: string; multiple: string; question: string; outcome: string },
  show: Show,
  url: string,
): string {
  const won = show.amount ? `${card.net}, ${card.multiple} my entry` : `${card.multiple} my entry`;
  const parts = [`Called it on Brot Markets: ${won}.`];
  if (show.question) parts.push(`"${card.question}" ${card.outcome}.`);
  parts.push(url);
  return parts.join("\n\n");
}
