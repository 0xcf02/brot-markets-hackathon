# IslandDAO's pictures

IslandDAO's logo and wordmark are IslandDAO's own marks, shown because Brot's check-in campaigns read IslandDAO V5's
check-ins (the devnet mirror of Tabi's program) and IslandDAO is the event's partner. Taken from islanddao.org, the
event's own site.

| File | What | Source | SHA-256 of the download |
|---|---|---|---|
| `wordmark.png` | the palm and "ISLAND DAO", light green, 901 x 189 (the event theme's logo, `features/campaign-page/event-theme.ts`) | `https://islanddao.org/images/islanddao-wordmark-light.png`, served as is | `bdaff0a2ba8ac9ade4c4de03f33581671fb5aba935782ab5cc2aba6e8f9da276` |
| `logo-light.webp` | the palm alone, light green, for a check-in card's mark on the dark theme (`features/campaigns/card-mark.tsx`) | `https://islanddao.org/images/islanddao-logo-light.png`, 993 x 1006 PNG, 2026-11-13 | `ac5b5f63615a5f118f55b0e593c8b31b73b6b87eb238d1f7d697941693610ccb` |
| `logo-dark.webp` | the palm alone, dark, for the same mark on the light theme | `https://islanddao.org/images/islanddao-logo-dark.png`, 993 x 1006 PNG, 2026-11-13 | `9b410e182e1c486b52cf05b1a08943eff0650bcfb5932695c2e3aa164322fae5` |

The two `logo-*.webp` were drawn on 2026-11-13 in a headless Chromium as the feeds' large logos were
(`../token-marks/SOURCES.md`): the whole palm, its colours untouched, scaled to fit inside the mark's circle (radius
186 px around the centre of a 384 x 384 canvas) and saved as WebP (quality 0.92), so none of the original file's
metadata is served. `og-final-day.png` (the final day's link preview) and `palm-hem.svg` (the page's hem) serve the
event page and are outside this table.
