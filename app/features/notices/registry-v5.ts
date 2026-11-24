/**
 * Purpose: the mandatory notices v5 adds (Sprint 34), listed with the screens that must show them and the components
 *          that draw them, joined to the site's list in registry.ts so tests/site/notices.test.ts checks them with the
 *          rest: an added prize is public and permanent, said before the wallet signs one (the privacy review of the
 *          fix round; the privacy draft's sponsors section) [AC]; (Sprint 44) the manipulable sentence by rule; and
 *          (Sprint 46) the closed-day flag on a gold or stock deadline and section 14's Clock sentence. The words come
 *          from their copy files and the SDK's catalogue.
 * Version: 0.3.0 (Sprint 46's fix round, coordinator L3: where the manipulable sentence shows since the founder's
 *          answer, the flag and the Clock sentence; 0.2.0, Sprint 44: the manipulable sentence)
 * Sprint:  34 (the review's fix round); 44; 46
 */
import { MANIPULABLE, SITE_WORDS } from "@brot/sdk/read";

import { SPONSOR } from "../campaign-page/copy-v5";
import { CANNOT_TELL_FLAG, CLOSED_DAY_FLAG } from "../feed-hours/copy-flag";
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
    // Sprint 44: the sentence by source; since 2026-11-24 the founder's "all A" gives it to K1, K2, K5 and K7 too.
    id: "manipulable",
    source:
      "QUESTION-FORMATS-SPEC 1.0.2 sections 3.2 and 14 [FD 2026-11-17, Q-20a and F-09 option 2]; K1, K2, K5 and K7 [FD 2026-11-24]",
    text: MANIPULABLE["anyone-with-money"].en,
    screens:
      "the page of every burn, locked liquidity, stake pool, validator stake, graduation, pool average and stake share campaign (kinds 1 to 5, 7 and 10), under the creator notice",
    drawnBy: [
      { file: "features/campaign-page/manipulable-note.tsx", uses: "manipulableNotice(kind)" },
      { file: "features/campaign-page/campaign-header.tsx", uses: "<ManipulableNote kind={c.kind} />" },
    ],
  },
  {
    id: "closed-day",
    source: "QUESTION-FORMATS-SPEC 1.0.2 section 7.10, P-1c (the site flags a campaign on a closed day) [FD 2026-11-24]",
    text: CLOSED_DAY_FLAG.en,
    screens:
      "the page of a price campaign on gold or a stock whose deadline Pyth's schedule has closed, until its result is recorded; the site's list of holidays ending, it cannot tell",
    drawnBy: [
      { file: "features/feed-hours/closed-day-note.tsx", uses: "CLOSED_DAY_FLAG" },
      { file: "features/feed-hours/closed-day-note.tsx", uses: "CANNOT_TELL_FLAG" },
      { file: "features/campaign-page/campaign-header.tsx", uses: "<ClosedDayNote campaign={c} />" },
    ],
  },
  {
    id: "cannot-tell",
    source: "QUESTION-FORMATS-SPEC 1.0.2 section 7.10, P-1c [FD 2026-11-24]",
    text: CANNOT_TELL_FLAG.en,
    screens: "the page of a price campaign on gold or a stock whose deadline is past the site's list of holidays",
    drawnBy: [{ file: "features/feed-hours/closed-day-note.tsx", uses: "CANNOT_TELL_FLAG" }],
  },
  {
    id: "clock-pace",
    source: "QUESTION-FORMATS-SPEC 1.0.2 sections 3.4 and 14 (a Clock question)",
    text: SITE_WORDS.clock.en,
    screens: "the page of every Clock campaign (kind 9), under the header",
    drawnBy: [
      { file: "features/campaign-page/manipulable-note.tsx", uses: "SITE_WORDS.clock.en" },
      { file: "features/campaign-page/campaign-header.tsx", uses: "<ManipulableNote kind={c.kind} />" },
    ],
  },
];
