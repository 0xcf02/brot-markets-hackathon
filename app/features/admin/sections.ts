/**
 * Purpose: the admin panel's sections, as data: each with its route, icon and state. The sidebar draws this list and
 *          nothing else, so a section is added here and in its own folder under features/admin and app/admin/(panel),
 *          without touching the shell. `live` sections are links; `planned` ones are shown disabled with the sprint
 *          that brings them: KOLs and BDs arrive with Levain, the partner programme with its credit system (Sprint 23).
 *          Bot-Discord (2026-10-22) configures and watches the project's Discord bot. ADMIN_LINKS are the panel's
 *          doors to tools that live outside it, each opened in a new tab: the team webmail (2026-10-23). Brioche
 *          (2026-11-01) is the team's board (docs/technical/BRIOCHE.md); Pretzel (2026-11-01) is the team's AI hub: its
 *          keys, spend and budgets. Vitrine (2026-11-02) shows the outreach, from the first email to the table, and its
 *          switches.
 * Version: 0.1.5 (Vitrine; 0.1.4, Pretzel; 0.1.3, Brioche; 0.1.2, the Webmail link; 0.1.1, Bot-Discord)
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19); the Bot-Discord tab (2026-10-22);
 *          the team webmail (2026-10-23); Brioche Q1 and Pretzel F1 (2026-11-01); Vitrine, the outreach dashboard (2026-11-02)
 */
import {
  Bot,
  Handshake,
  LayoutDashboard,
  Mail,
  Megaphone,
  Sparkles,
  SquareKanban,
  Store,
  WalletCards,
  type LucideIcon,
} from "lucide-react";

export type AdminSection = {
  id: string;
  label: string;
  href: `/admin${string}`;
  icon: LucideIcon;
  state: "live" | "planned";
  /** For a planned section: the sprint that brings it. */
  sprint?: number;
};

export const ADMIN_SECTIONS: readonly AdminSection[] = [
  { id: "dashboard", label: "Dashboard", href: "/admin", icon: LayoutDashboard, state: "live" },
  { id: "wallets", label: "Wallets", href: "/admin/wallets", icon: WalletCards, state: "live" },
  { id: "discord", label: "Bot-Discord", href: "/admin/discord", icon: Bot, state: "live" },
  { id: "brioche", label: "Brioche", href: "/admin/brioche", icon: SquareKanban, state: "live" },
  { id: "pretzel", label: "Pretzel", href: "/admin/pretzel", icon: Sparkles, state: "live" },
  { id: "vitrine", label: "Vitrine", href: "/admin/vitrine", icon: Store, state: "live" },
  { id: "kols", label: "KOLs", href: "/admin/kols", icon: Megaphone, state: "planned", sprint: 23 },
  { id: "bds", label: "BDs", href: "/admin/bds", icon: Handshake, state: "planned", sprint: 23 },
];

/** A tool outside the panel: a plain link, from the domain's root (not under the site's /dev0x), in a new tab. */
export type AdminLink = { id: string; label: string; href: `/${string}`; icon: LucideIcon };

export const ADMIN_LINKS: readonly AdminLink[] = [
  // The team webmail (deploy/webmail): Roundcube in the brand's skin, served by the landing at brot.markets/webmail.
  { id: "webmail", label: "Webmail", href: "/webmail/", icon: Mail },
];

/** The section a path belongs to: the longest route that is the path or a parent of it. */
export function sectionOf(pathname: string, sections: readonly AdminSection[] = ADMIN_SECTIONS): AdminSection | null {
  const fits = sections.filter((s) => pathname === s.href || pathname.startsWith(`${s.href}/`));
  return fits.sort((a, b) => b.href.length - a.href.length)[0] ?? null;
}

export const sectionById = (id: string): AdminSection => {
  const found = ADMIN_SECTIONS.find((s) => s.id === id);
  if (!found) throw new Error(`no admin section ${id}`);
  return found;
};
