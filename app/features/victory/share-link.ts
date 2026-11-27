/**
 * Purpose: the shared win's link (2026-11-16, the founder: the X post carries the campaign's link and the win's picture
 *          shows by itself, with nothing to press). The link is the campaign's page with the win and the picture's
 *          choices in its query: `?w=<signature>.<instruction>.<inner instruction>` names the settlement (one
 *          transaction can settle several entries) and `?s=<chips>-<theme>` what the baker chose to show (q question,
 *          a amount won, u value in US$, e what went in; d dark or l light). The page then names a picture the server
 *          draws from the chain's record of that settlement (`/c/<id>/win/<key>/<flags>.png`), never from numbers in
 *          the link. The settlement is public on the chain; the link names no wallet, but one who looks the transaction
 *          up finds it, as the campaign and the amount already allow [FD 2026-11-16]. Pure: browser and server.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (the Victory Screen's link preview, 2026-11-16)
 */
import { DEFAULT_SHOW, type Show, type Theme } from "./card-layout";
import type { Win } from "./model";

const KEY = /^[1-9A-HJ-NP-Za-km-z]{64,88}\.\d{1,3}\.\d{1,3}$/;
const FLAGS = /^(q?)(a?)(u?)(e?)-([dl])$/;

/** The settlement a shared link names, or `null` for a win not read from the chain. */
export const shareKeyOf = (win: Win): string | null =>
  win.key ? `${win.key.signature}.${win.key.ix}.${win.key.inner}` : null;

export const isShareKey = (text: string | null | undefined): text is string => !!text && KEY.test(text);

/** The picture's choices as the link carries them: "qa-d" is the question and the amount, dark. */
export const flagsOf = (show: Show, theme: Theme): string =>
  `${show.question ? "q" : ""}${show.amount ? "a" : ""}${show.usd ? "u" : ""}${show.entry ? "e" : ""}-${theme[0]}`;

/** The choices a link's flags name, or `null` when they are not this shape. */
export function readFlags(text: string | null | undefined): { show: Show; theme: Theme } | null {
  const m = text ? FLAGS.exec(text) : null;
  if (!m) return null;
  return {
    show: { ...DEFAULT_SHOW, question: m[1] === "q", amount: m[2] === "a", usd: m[3] === "u", entry: m[4] === "e" },
    theme: m[5] === "l" ? "light" : "dark",
  };
}

/**
 * The page's link with the win: `page` is the page's whole URL (scheme included). A pot's page already carries its opening
 * (`/p/<pot>?opening=2`), so the win joins that query instead of starting a second one.
 */
export const shareUrlOf = (page: string, key: string, flags: string): string =>
  `${page}${page.includes("?") ? "&" : "?"}w=${key}&s=${flags}`;

/** Where the server draws the shared win's picture, from the site's root. */
export const cardPathOf = (id: string, key: string, flags: string): string => `/c/${id}/win/${key}/${flags}.png`;

/** Where the server draws a pot's shared win, from the site's root (Sprint 52): the pot's address, never a wallet. */
export const potCardPathOf = (pot: string, key: string, flags: string): string => `/p/${pot}/win/${key}/${flags}.png`;
