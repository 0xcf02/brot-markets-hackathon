/**
 * Purpose: an event theme for one campaign page, chosen by the campaign's id (a u64 the program never reuses), never by
 *          anything a creator types: IslandDAO V5's final-day check-in campaign the home page lists (the second one,
 *          opened by the team on 2026-11-10 at 14:28 UTC; the first, unlisted, keeps the plain page). The
 *          theme names the page's colours (styles/ui/event-islanddao.css), the ribbon, the partner's wordmark, the folder
 *          of Baked's poses for the page (public/mascot/<outfit>/), the words of the question set in the event's green,
 *          and the link preview of that one page.
 * Version: 0.1.1 (2026-11-10: the listed campaign, not the unlisted first; 0.1.0, IslandDAO V5's final day, Ronaldo's
 *          request and Lucas's design)
 * Sprint:  the IslandDAO check-in mirror (2026-11-09)
 */

export type EventTheme = {
  /** The value of `data-event-theme`, which the stylesheet keys on. */
  key: "islanddao";
  ribbon: string;
  /** The last words of the page's question, set in the event's green when the question ends with them. */
  accent: string;
  logo: { src: string; alt: string; width: number; height: number };
  /** Baked's eight poses for this page, in public/mascot/<outfit>/. */
  outfit: string;
  share: { title: string; description: string; image: string; width: number; height: number };
};

/** The public address of the v5 site, for the link preview's image (a preview needs an absolute URL). */
const SITE = "https://v5.brot.markets";

const THEMES: Readonly<Record<string, EventTheme>> = {
  // "One last push for the culture! Will we see 60 check-ins on the final day of IslandDAO V5?" (copy 2, CFBX7Leq…c4McM)
  "5368792077394394715": {
    key: "islanddao",
    ribbon: "IslandDAO V5 · final day · Florianópolis",
    accent: "IslandDAO V5?",
    logo: { src: "/img/islanddao/wordmark.png", alt: "IslandDAO", width: 901, height: 189 },
    outfit: "beach",
    share: {
      title: "One last push for the culture! 60 check-ins on IslandDAO V5's final day?",
      description: "Join YES or NO with test SOL on Brot. The count comes from IslandDAO V5's check-ins on Solana.",
      image: `${SITE}/img/islanddao/og-final-day.png`,
      width: 1200,
      height: 630,
    },
  },
};

/** The theme of the campaign with this id (the route's id or the campaign's own), or null for every other campaign. */
export const eventThemeOf = (id: string | bigint | null | undefined): EventTheme | null =>
  id === null || id === undefined ? null : (THEMES[id.toString()] ?? null);

/** The question cut around the theme's accent when it ends the question; null when it does not. */
export function accentParts(sentence: string, accent: string): [string, string] | null {
  return sentence.endsWith(accent) ? [sentence.slice(0, sentence.length - accent.length), accent] : null;
}
