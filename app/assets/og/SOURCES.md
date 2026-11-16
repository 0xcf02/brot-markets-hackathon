# The win card's files on the server

The Victory Screen's link preview (2026-11-16) draws the win card on the site's server with next/og, which reads
TrueType fonts and PNG pictures, not the site's WOFF2 fonts or WebP art. These are the same fonts and pictures the
browser's card uses (`features/victory/card-draw.ts`), kept here in the shapes next/og reads. They are read from disk by
`features/victory/og-font.ts` and `card-server.tsx`, never served by the site.

| File | What | Source | Licence |
|---|---|---|---|
| `BarlowCondensed-700.ttf` | Barlow Condensed Bold, whole | Google Fonts CSS API (`family=Barlow+Condensed:wght@700`, TrueType), 2026-11-16 | SIL OFL 1.1, `OFL-barlowcondensed.txt` |
| `Inter-400.ttf` to `Inter-700.ttf` | Inter at 400, 500, 600 and 700, cut to Basic Latin, Latin-1 and `“”‘’…·×≈—–•→€£¥✓` | Google Fonts CSS API (`family=Inter:wght@<w>&text=…`, TrueType), 2026-11-16 | SIL OFL 1.1, `OFL-inter.txt` |
| `PixelifySans-600.ttf` | Pixelify Sans SemiBold, whole | Google Fonts CSS API (`family=Pixelify+Sans:wght@600`, TrueType), 2026-11-16 | SIL OFL 1.1, `OFL-pixelifysans.txt` |
| `win-sol.png`, `win-usdc.png` | The founder's win art at 480 × 480 | `public/mascot/win-sol.webp`, `win-usdc.webp` (2026-11-13), converted with Pillow | Brot's own |
| `brot-loaf.png` | The loaf of the wordmark | `public/img/brot-loaf.webp`, converted with Pillow | Brot's own |

The OFL texts are the ones in `github.com/google/fonts` (`ofl/<family>/OFL.txt`). The cut of Inter keeps the files
small (60 KB each, against 325 KB); Inter only writes the card's small labels, and a character outside the cut is left
out of the picture rather than drawn wrong. The question and the amounts are in Barlow Condensed, kept whole.
