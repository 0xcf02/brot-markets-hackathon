/**
 * Purpose: the mandatory notices v5 adds (Sprint 34), listed with the screens that must show them and the components
 *          that draw them, joined to the site's list in registry.ts so tests/site/notices.test.ts checks them with the
 *          rest: an added prize is public and permanent, said before the wallet signs one (the privacy review of the
 *          fix round; the privacy draft's sponsors section) [AC]. The words come from their copy files.
 * Version: 0.1.0
 * Sprint:  34 (the review's fix round)
 */
import { SPONSOR } from "../campaign-page/copy-v5";
import type { MandatoryNotice } from "./registry";

export const V5_NOTICES: readonly MandatoryNotice[] = [
  {
    id: "sponsor-public",
    source: "the privacy draft's sponsors section [AC]; Sprint 34's privacy review (an added prize is public, permanent, labelled)",
    text: SPONSOR.publicNotice,
    screens: "the campaign page's \"Add a prize to this pot\", before the wallet signs",
    drawnBy: [{ file: "features/campaign-page/sponsor-panel.tsx", uses: "SPONSOR.publicNotice" }],
  },
];
