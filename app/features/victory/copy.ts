/**
 * Purpose: the Victory Screen's texts, in one place, in the founder's redesign's words (2026-11-13): the dialog (hero,
 *          receipt, campaign link), the share panel (formats, chips, actions and what each action did), the win
 *          notification and Baked's lines in the bubble. The campaign link says "Price campaign", in the site's words
 *          (`copy-vocabulary.test.ts`), where the design used a word the site never says.
 * Version: 0.3.0 (the step before X; 0.2.0, the redesign's words; 0.1.0, the first screen)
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
  artAlt: (coin: string) => `Baked, the Brot mascot, in a sack of flour, handing out ${coin} coins to cheering little loaves`,
  putIn: "You put in",
  turbo: (v: string) => `Turbo ${v}`,
  voucher: (v: string) => `voucher ${v}`,
  cameBack: "Came back",
  inclTurbo: (v: string) => `incl. Turbo ${v}`,
  pot: "The pot",
  won: (side: string, day: string) => `${side} won · ${day}`,
  campaignHint: (kind: string) => `${kind} campaign · see how it settled`,
  see: "See your win",
  toastTitle: (net: string) => `You won ${net}`,
  toastText: (multiple: string, question: string) => `${multiple} what you put in · ${question}`,
};

/** One way's words: `keys` are the paste keys on a computer (`Ctrl+V`, `⌘V`), `null` on a phone. */
type StepWords = { head: string; body: (keys: string | null) => string };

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
  /** The step before X opens (x-step.tsx): how the picture gets into the post, by the way it travels. */
  step: {
    paste: {
      head: "Image copied ✓",
      body: (keys) =>
        keys
          ? `X opens in a new tab with your text. Click in the post and press ${keys}: the image goes in, then post.`
          : "X opens with your text. Touch and hold in the post, then Paste: the image goes in, then post.",
    },
    pick: {
      head: "Image saved to your downloads",
      body: () => "X opens in a new tab with your text. Click the picture icon in the post and choose the saved image.",
    },
    hold: {
      head: "Save the image first",
      body: () => "Press and hold the image below and save it. Then open X and add it with the picture icon.",
    },
  } satisfies Record<"paste" | "pick" | "hold", StepWords>,
  openX: "Open X",
  close: "Close",
  shared: "Shared.",
  linkNotCopied: "The browser did not allow the copy.",
};

/** The X post: it follows the chips, so nothing hidden on the image is in the text. */
export function postText(
  card: { net: string; multiple: string; question: string; outcome: string },
  show: Show,
  url: string,
): string {
  const amount = show.amount ? ` (${card.net})` : "";
  const on = show.question ? ` on “${card.question}” ${card.outcome}` : "";
  return `Called it on Brot Markets — ${card.multiple} my entry${amount}${on}.\nSettled by the chain, not by an opinion.\n${url}`;
}
