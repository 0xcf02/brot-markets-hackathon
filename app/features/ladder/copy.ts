/**
 * Purpose: the words of a campaign's ladder on its page (catalogue V2 and P5; D-m vocabulary; English per L-01).
 * Version: 0.1.0
 * Sprint:  catalogue V2 and P5
 */

export const LADDER = {
  title: "Same question, other targets",
  siblings: "Open now on this asset and deadline:",
  none: "No other target is open on this asset and deadline yet.",
  open: "Open another target:",
  further: (above: boolean, text: string) => `At or ${above ? "above" : "below"} ${text}`,
  otherWay: (above: boolean, text: string) => `The other way: at or ${above ? "above" : "below"} ${text}`,
  note: "Each target is its own campaign, opened and paid like any other. The link only fills in the form; you check and sign.",
} as const;
