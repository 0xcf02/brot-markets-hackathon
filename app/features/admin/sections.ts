/**
 * Purpose: the admin panel's sections, as data: each with its route, icon and state. The sidebar draws this list and
 *          nothing else, so a section is added here and in its own folder under features/admin and app/admin/(panel),
 *          without touching the shell. `live` sections are links; a `planned` one would be shown disabled with the
 *          sprint that brings it (none is planned since Sprint 33, which made KOLs and BDs live).
 *          Bot-Discord (2026-10-22) configures and watches the project's Discord bot. ADMIN_LINKS are the panel's
 *          doors to tools that live outside it, each opened in a new tab: the team webmail (2026-10-23). Brioche
 *          (2026-11-01) is the team's board (docs/technical/BRIOCHE.md); Pretzel (2026-11-01) is the team's AI hub: its
 *          keys, spend and budgets. Vitrine (2026-11-02) shows the outreach, from the first email to the table, and its
 *          switches. Since Sprint 33 the v5 pages are live (spec 1.0.5 §9.6): KOLs and BDs, sponsors, seeders,
 *          payouts, Crumbs, house campaigns, switches, roles and Brot's balances. Build log (2026-11-06) makes the
 *          weekly public card for #buildinpublic and shares it on X and Instagram.
 * Version: 0.2.2 (the Build log tab; 0.2.1, v5 with the team's tabs; 0.2.0, Sprint 33: the v5 pages; 0.1.5, Vitrine;
 *          0.1.4, Pretzel; 0.1.3, Brioche; 0.1.2, the Webmail link; 0.1.1, Bot-Discord)
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19); the Bot-Discord tab (2026-10-22);
 *          the team webmail (2026-10-23); Brioche Q1 and Pretzel F1 (2026-11-01); Vitrine, the outreach dashboard
 *          (2026-11-02); 33
 */
import {
  Bot,
  Cookie,
  Gift,
  Handshake,
  House,
  KeyRound,
  Landmark,
  LayoutDashboard,
  Mail,
  Megaphone,
  Rocket,
  Send,
  Sparkles,
  SquareKanban,
  Sprout,
  Store,
  ToggleLeft,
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
  { id: "build-log", label: "Build log", href: "/admin/build-log", icon: Rocket, state: "live" },
  { id: "kols", label: "KOLs", href: "/admin/kols", icon: Megaphone, state: "live" },
  { id: "bds", label: "BDs", href: "/admin/bds", icon: Handshake, state: "live" },
  { id: "sponsors", label: "Sponsors", href: "/admin/sponsors", icon: Gift, state: "live" },
  { id: "seeders", label: "Seeders", href: "/admin/seeders", icon: Sprout, state: "live" },
  { id: "payouts", label: "Payouts", href: "/admin/payouts", icon: Send, state: "live" },
  { id: "crumbs", label: "Crumbs", href: "/admin/crumbs", icon: Cookie, state: "live" },
  { id: "house", label: "House", href: "/admin/house", icon: House, state: "live" },
  { id: "switches", label: "Switches", href: "/admin/switches", icon: ToggleLeft, state: "live" },
  { id: "roles", label: "Roles", href: "/admin/roles", icon: KeyRound, state: "live" },
  { id: "balances", label: "Balances", href: "/admin/balances", icon: Landmark, state: "live" },
  { id: "keys", label: "API keys", href: "/admin/keys", icon: KeyRound, state: "live" }, // Sprint 38, the open API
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
