/**
 * Purpose: the chef's words in the panel (English, as the panel's): the Kitchen, Orders and Memory pages, what the
 *          kitchen's state means, how a partner signs in to his own Claude and GitHub inside it (never here: Pretzel
 *          never sees a subscription's login, AI-HUB.md §2), and the tool names an order's thread shows.
 * Version: 0.1.0
 * Sprint:  Pretzel F2 (2026-11-02)
 */
import type { Kitchen } from "./chef-schemas";

export const KITCHEN = {
  title: "Your kitchen",
  intro:
    "A private sandbox on the team's server with the official Claude Code, gh and git. Only you open it. Your Claude and GitHub logins stay inside it; Pretzel never sees them.",
  firstTime: [
    "Open the console and run claude, then /login with your own Pro or Max plan.",
    "Run gh auth login with your own GitHub account.",
    "Clone the repository: gh repo clone lglucas/Bakedtruth ~/work/Bakedtruth",
  ],
  console: "Console",
  consoleHint: "your sandbox's terminal; closing the tab keeps the session running",
  rebuildWarn:
    "Rebuild makes a new container from the current image. Your home folder (logins, repository, notes) stays.",
} as const;

export function kitchenState(k: Kitchen): string {
  if (k.manager === "down") return "The sandbox manager is not answering on the server.";
  if (!k.exists) return "Not built yet. Start it to make your sandbox.";
  return k.running ? "Running." : "Stopped. It starts again when you open the console or send an order.";
}

export const ORDERS = {
  title: "Orders",
  intro:
    "Ask the chef for something; it works in your kitchen with your Claude, the team's memory and the archive. Each order keeps its conversation.",
  none: "No orders yet.",
  newTitle: "A new order",
  busy: "The chef is working…",
  closed: "This order is closed.",
} as const;

export const MEMORY = {
  title: "Memory",
  intro:
    "What the chef reads before every order. The project's and the team's are shared; yours is only yours. The chef may only propose a change; a partner accepts it here.",
  scopes: {
    project: { label: "The project", hint: "what Brot is, the phase, the rules", max: 6_000 },
    team: { label: "The team", hint: "decisions and habits of the partners", max: 4_000 },
    mine: { label: "Mine", hint: "only for your own orders", max: 1_500 },
  },
  proposals: "Proposals waiting",
  noProposals: "Nothing waiting.",
} as const;

export const ROLE_NAMES: Record<string, string> = { user: "You", assistant: "Chef", tool: "Tool", system: "Pretzel" };

export const kb = (n: number | null): string =>
  n === null ? "—" : n >= 1_048_576 ? `${(n / 1_048_576).toFixed(1)} GB` : `${Math.round(n / 1024)} MB`;

export const when = (iso: string | null): string => (iso ? `${iso.slice(0, 16).replace("T", " ")} UTC` : "—");
