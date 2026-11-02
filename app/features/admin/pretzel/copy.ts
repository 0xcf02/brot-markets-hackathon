/**
 * Purpose: the Pretzel tab's words (English, as the panel's): its title and sub-sections, the providers' names, what a
 *          page says when Pretzel cannot be read (with what to check, never the URL or the token), the routes'
 *          refusals, and the money and token formats the pages share.
 * Version: 0.1.0
 * Sprint:  Pretzel F1 (2026-11-01)
 */
import type { PretzelFailure } from "./client";
import type { Provider } from "./schemas";

export const PRETZEL = {
  title: "Pretzel",
  intro:
    "The team's AI hub: the API keys the agents use, what each one spent this month and its budget. A key is checked with its provider before it is kept, and never shown again.",
  nav: "Pretzel sections",
} as const;

export const SUB_SECTIONS = [
  { id: "connections", label: "Connections", href: "/admin/pretzel" },
  { id: "usage", label: "Usage", href: "/admin/pretzel/usage" },
  { id: "history", label: "History", href: "/admin/pretzel/history" },
] as const;

export const PROVIDER_NAMES: Record<Provider, string> = {
  anthropic: "Anthropic",
  openai: "OpenAI",
  gemini: "Google Gemini",
  openrouter: "OpenRouter",
};

export const STATUS_NAMES = { active: "Active", paused: "Paused", revoked: "Revoked", error: "Key failed" } as const;

export const UNAVAILABLE: Record<PretzelFailure["reason"], string> = {
  not_configured:
    "Pretzel is not configured on this server: set ADMIN_PRETZEL_URL and ADMIN_PRETZEL_TOKEN for the site, and PRETZEL_ADMIN_TOKEN (the same token) for Pretzel.",
  unreachable: "Pretzel did not answer. Check that brot-pretzel is running on its loopback port.",
  refused: "Pretzel refused the panel's request. Check that the site's ADMIN_PRETZEL_TOKEN equals PRETZEL_ADMIN_TOKEN.",
  malformed: "Pretzel answered in a shape this site does not know. Release the site and Pretzel together.",
  rejected: "Pretzel could not do this.",
};

export const REFUSALS = {
  admin_off: "The team panel is not configured on this server.",
  cross_origin: "Change Pretzel from the panel's own pages.",
  signed_out: "Your team session has ended. Sign in again.",
  pretzel_off: UNAVAILABLE.not_configured,
  invalid: "Check the form: a value is missing or out of range.",
  not_found: "That is no longer there.",
  pretzel_unreachable: UNAVAILABLE.unreachable,
  pretzel_refused: UNAVAILABLE.refused,
  pretzel_malformed: UNAVAILABLE.malformed,
} as const;

export const NETWORK_FAILURE = "The panel's server did not answer. Check your connection and try again.";

export const usd = (n: number): string =>
  `US$ ${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const tokens = (n: number): string =>
  n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1_000 ? `${(n / 1_000).toFixed(1)}k` : String(Math.round(n));

/** The month before or after `YYYY-MM`. */
export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export const shortWallet = (w: string): string => `${w.slice(0, 4)}…${w.slice(-4)}`;
