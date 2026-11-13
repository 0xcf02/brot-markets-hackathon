/**
 * Purpose: the site's fonts, served by the site itself: Barlow Condensed 700 for display and numbers, Inter 400, 500
 *          and 600 for text, and Pixelify Sans 600 for Baked's speech bubble on the Victory Screen and its share card
 *          (not preloaded: only that screen uses it). next/font downloads them at build time and self-hosts them, so
 *          the browser never calls a font host. layout.tsx applies the className of each and the CSS variables they set.
 * Version: 0.2.0 (Pixelify Sans for the Victory Screen's bubble; 0.1.0, Sprint 09)
 * Sprint:  09 (site shell, theme and wallet); the Victory Screen
 */
import { Barlow_Condensed, Inter, Pixelify_Sans } from "next/font/google";

export const barlow = Barlow_Condensed({
  weight: ["700"],
  subsets: ["latin"],
  display: "swap",
  variable: "--font-barlow",
});

export const inter = Inter({
  weight: ["400", "500", "600"],
  subsets: ["latin"],
  display: "swap",
  variable: "--font-inter",
});

export const pixel = Pixelify_Sans({
  weight: ["600"],
  subsets: ["latin"],
  display: "swap",
  preload: false,
  variable: "--font-pixel",
});

/** The classes for <html>: every variable, in one string. */
export const fontClassName = `${barlow.variable} ${inter.variable} ${pixel.variable}`;
