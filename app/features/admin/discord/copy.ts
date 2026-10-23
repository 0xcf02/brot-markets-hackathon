/**
 * Purpose: the Bot-Discord tab's words (English, as the panel's; D-m vocabulary: campaign, entry, baker, creator, pot):
 *          its title and sub-sections, what each page says when the bot cannot be read (with what to check, never the
 *          URL or the token), the write routes' refusals, and the words the forms share.
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
import type { BotFailure } from "./client";

export const DISCORD = {
  title: "Bot-Discord",
  intro:
    "The project's Discord bot: its state, its settings and what it recorded. Every change here is in its history.",
  nav: "Bot-Discord sections",
  saved: "Saved.",
  saving: "Saving…",
  save: "Save",
  cancel: "Cancel",
  never: "never",
  unknown: "unknown",
} as const;

export const SUB_SECTIONS = [
  { id: "overview", label: "Overview", href: "/admin/discord" },
  { id: "gate", label: "Gate", href: "/admin/discord/gate" },
  { id: "tickets", label: "Tickets", href: "/admin/discord/tickets" },
  { id: "invites", label: "Invites", href: "/admin/discord/invites" },
  { id: "points", label: "Points", href: "/admin/discord/points" },
  { id: "texts", label: "Texts", href: "/admin/discord/texts" },
  { id: "meetings", label: "Meetings", href: "/admin/discord/meetings" },
  { id: "history", label: "History", href: "/admin/discord/history" },
] as const;

/** A page that could not read the bot: what happened and what to check. */
export const UNAVAILABLE: Record<BotFailure["reason"], string> = {
  not_configured:
    "The bot is not configured on this server: set ADMIN_BOT_URL and ADMIN_BOT_TOKEN for the site, and BOT_ADMIN_TOKEN (the same token) for the bot.",
  unreachable: "The bot did not answer. Check that the Discord bot is running on its loopback port.",
  refused:
    "The bot refused the panel's request. Check that the site's ADMIN_BOT_TOKEN equals the bot's BOT_ADMIN_TOKEN, and that the bot has one.",
  malformed:
    "The bot answered in a shape this site does not know. Release the site and the bot from the same contract.",
  rejected: "The bot could not do this.",
};

/** The write routes' refusals, by code; a rejection by the bot carries the bot's own sentence instead. */
export const REFUSALS = {
  admin_off: "The team panel is not configured on this server.",
  cross_origin: "Change the bot from the panel's own pages.",
  signed_out: "Your team session has ended. Sign in again.",
  bot_off: UNAVAILABLE.not_configured,
  invalid: "Check the form: a value is missing or out of range.",
  not_found: "That is no longer there.",
  bot_unreachable: UNAVAILABLE.unreachable,
  bot_refused: UNAVAILABLE.refused,
  bot_malformed: UNAVAILABLE.malformed,
} as const;

/** What a bot status means when the bot sent no sentence of its own. */
export const BOT_STATUS: Record<number, string> = {
  400: "The bot found a value it does not accept.",
  404: "The bot no longer has that.",
  409: "The bot cannot do that in its current state.",
  502: "Discord refused the bot's request. Try again in a moment.",
};

/** The browser's own failure: the panel's server did not answer as JSON. */
export const NETWORK_FAILURE = "The panel's server did not answer. Check your connection and try again.";
