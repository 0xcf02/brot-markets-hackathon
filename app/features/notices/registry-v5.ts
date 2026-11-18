/**
 * Purpose: the mandatory notices v5 adds (Sprint 34), listed with the screens that must show them and the components
 *          that draw them, joined to the site's list in registry.ts so tests/site/notices.test.ts checks them with the
 *          rest: an added prize is public and permanent, said before the wallet signs one (the privacy review of the
 *          fix round; the privacy draft's sponsors section) [AC]; and (Sprint 44) the manipulable sentence by rule. The
 *          words come from their copy files and the SDK's catalogue.
 * Version: 0.2.0 (Sprint 44: the manipulable sentence)
 * Sprint:  34 (the review's fix round); 44
 */
import { MANIPULABLE } from "@brot/sdk/read";

import { SPONSOR } from "../campaign-page/copy-v5";
import type { MandatoryNotice } from "./registry";

export const V5_NOTICES: readonly MandatoryNotice[] = [
  {
    id: "sponsor-public",
    source:
      "the privacy draft's sponsors section [AC]; Sprint 34's privacy review (an added prize is public, permanent, labelled)",
    text: SPONSOR.publicNotice,
    screens: 'the campaign page\'s "Add a prize to this pot", before the wallet signs',
    drawnBy: [{ file: "features/campaign-page/sponsor-panel.tsx", uses: "SPONSOR.publicNotice" }],
  },
  {
    // Sprint 44: the sentence by source; K1, K2, K5 and K7 join once the founders confirm theirs (the SDK's list).
    id: "manipulable",
    source: "QUESTION-FORMATS-SPEC 1.0.2 sections 3.2 and 14 [FD 2026-11-17, Q-20a and F-09 option 2]",
    text: MANIPULABLE["anyone-with-money"].en,
    screens: "the page of every stake pool and validator stake campaign (21, 22, 23 and 75), under the creator notice",
    drawnBy: [
      { file: "features/campaign-page/manipulable-note.tsx", uses: "manipulableNotice(kind)" },
      { file: "features/campaign-page/campaign-header.tsx", uses: "<ManipulableNote kind={c.kind} />" },
    ],
  },
];
