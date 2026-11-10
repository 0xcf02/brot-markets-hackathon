/**
 * Purpose: the chef's words in the panel (English, as the panel's): the Kitchen, Orders and Memory pages, what the
 *          kitchen's state means, how a partner signs in to his own Claude and GitHub inside it (never here: Pretzel
 *          never sees a subscription's login, AI-HUB.md §2), and the tool names an order's thread shows.
 *          From F5 the kitchen also has Codex, signed in with the partner's own ChatGPT plan.
 * Version: 0.2.0
 * Sprint:  Pretzel F2 (2026-11-02); Pretzel F5 (2026-11-03)
 */
import type { Chef, Kitchen } from "./chef-schemas";

export const KITCHEN = {
  title: "Your kitchen",
  intro:
    "A private sandbox on the team's server with the official Claude Code, Codex, gh and git. Only you open it. Your Claude, ChatGPT and GitHub logins stay inside it; Pretzel never sees them.",
  firstTime: [
    "Open the console and run claude, then /login with your own Pro or Max plan.",
    "For Codex: turn on device code login in ChatGPT's settings (Security), then run codex login --device-auth with your own ChatGPT plan and check with codex login status.",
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
    "Ask the chef for something; it works in your kitchen with your Claude or your Codex, the team's memory and the archive. Each order keeps its conversation and its chef.",
  none: "No orders yet.",
  chefLabel: "Chef",
  chefHint: {
    claude: "Claude Code on your Claude plan; images through the stations, on your API connections.",
    codex: "Codex on your ChatGPT plan; images made by Codex itself, on that plan.",
  },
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

export const CHEF_NAMES: Record<Chef, string> = { claude: "Claude Code", codex: "Codex" };

export const ROLE_NAMES: Record<string, string> = { user: "You", assistant: "Chef", tool: "Tool", system: "Pretzel" };

export const kb = (n: number | null): string =>
  n === null ? "—" : n >= 1_048_576 ? `${(n / 1_048_576).toFixed(1)} GB` : `${Math.round(n / 1024)} MB`;

export const when = (iso: string | null): string => (iso ? `${iso.slice(0, 16).replace("T", " ")} UTC` : "—");
