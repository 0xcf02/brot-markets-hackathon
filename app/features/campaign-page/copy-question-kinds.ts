/**
 * Purpose: the campaign page's words for kinds 11 to 15, 17 and 18, the house demonstrations (QUESTION-FORMATS-SPEC 1.0.8 sections 3.3, 7.9 and
 *          14): each kind's name, its rule in full and in one line, and the line every one of them carries, that it is a demonstration
 *          Brot controls. Called by ./copy-clock-stake.ts, which joins them to kinds 9, 10 and 19. A rule says what decides YES, the one account
 *          that is read and, where a number can be moved, who can move it by the catalogue's own sentence (../../../packages/sdk, `manipulableSentence`,
 *          still unconfirmed, so shown nowhere by it). Operators are named by ROLE here, never a key beside a name (privacy review M1).
 * Version: 0.1.0
 * Sprint:  55 (lane qw)
 *
 * [PROP] Every sentence here is this lane's proposal for Ronaldo. A page shows one only for a campaign of its kind, which the program opens only while the
 * kind's bit of `kinds_enabled` is on (the bits stay off on devnet), and only the house opens one. The site's barred words are kept out (tests/site/copy-vocabulary.test.ts).
 */
export const QUESTION_COUNTER_NAMES = {
  "damm-fees": "Pool fees",
  "amm-locked-lp": "Locked LP",
  "clmm-fees": "Pool fees",
  "curve-within": "Fast graduation",
  "pepper-curve": "Graduation",
  "kamino-vault-fees": "Vault fees",
  "hub-burns": "Buyback burn",
} as const;

type Terms = { name: string; target: string; deadline: string };

const DEMO =
  "This is a demonstration: Brot controls this account, and the keys that could move the number cannot join.";
const GROWS = "The counter only grows, so entries lock the moment it reaches the target.";
const BEFORE = "YES counts only if the program reads it before the deadline; read later, it resolves NO.";

/** The seven rules in full; each is followed by the unreadable-account line in ../copy.ts's `ruleText`. */
export const counterRules = (a: Terms) => ({
  "damm-fees": `YES if the Meteora DAMM v2 pool ${a.name} has booked at least ${a.target} in protocol fees on its wrapped-SOL side before ${a.deadline}. ${GROWS} ${BEFORE} ${DEMO}`,
  "amm-locked-lp": `YES if the pool ${a.name} on Meteora's older program has at least ${a.target} LP units locked before ${a.deadline}. ${GROWS} ${BEFORE} ${DEMO}`,
  "clmm-fees": `YES if the pool ${a.name} has collected at least ${a.target} in fees on its wrapped-SOL side before ${a.deadline}. ${GROWS} ${BEFORE} ${DEMO}`,
  "curve-within": `YES if the Meteora launch curve ${a.name} completes within ${a.target} of its launch. The program reads the second the pool itself stamped, so a curve completed in time is YES even when it is read later; one completed after the window is NO. Entries lock the moment the curve completes. YES can be bought by anyone who pays the rest of the curve. ${DEMO}`,
  "pepper-curve": `YES if the pepper_curve token ${a.name} graduates by ${a.deadline}. Its graduation is stamped by the curve's own keeper, which Brot does not run: a curve that is not stamped by the deadline is NO. Entries lock once the curve is full. ${DEMO}`,
  "kamino-vault-fees": `YES if the Kamino vault ${a.name} has charged at least ${a.target} in performance fees before ${a.deadline}. ${GROWS} ${BEFORE} ${DEMO}`,
  "hub-burns": `YES if the buyback hub's record ${a.name} shows at least ${a.target} tokens burned before ${a.deadline}. ${GROWS} ${BEFORE} Whoever runs the buyback can move this number. ${DEMO}`,
});

/** The seven rules in one line, without the deadline (../copy.ts adds it). */
export const counterConditions = (a: Terms) => ({
  "damm-fees": `YES if the Meteora DAMM v2 pool ${a.name} books at least ${a.target} in protocol fees`,
  "amm-locked-lp": `YES if the pool ${a.name} has at least ${a.target} LP units locked`,
  "clmm-fees": `YES if the pool ${a.name} collects at least ${a.target} in fees`,
  "curve-within": `YES if the Meteora launch curve ${a.name} completes within ${a.target} of its launch`,
  "pepper-curve": `YES if the pepper_curve token ${a.name} graduates`,
  "kamino-vault-fees": `YES if the Kamino vault ${a.name} charges at least ${a.target} in performance fees`,
  "hub-burns": `YES if the buyback burns at least ${a.target} tokens`,
});

/** The word before a kind's deadline in a one-line rule (`curve-within` names its window instead). */
export const COUNTER_BY = {
  "damm-fees": "before",
  "amm-locked-lp": "before",
  "clmm-fees": "before",
  "pepper-curve": "by",
  "kamino-vault-fees": "before",
  "hub-burns": "before",
} as const;
