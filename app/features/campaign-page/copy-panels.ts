/**
 * Purpose: the campaign page's panel words (BR-23; D-m vocabulary; English per L-01): the re-check panel, the pot and
 *          the activity. Moved out of ./copy.ts unchanged when Sprint 46 added kinds 9 and 10's rules there, so that
 *          file stays near 200 lines; ./copy.ts re-exports all three.
 * Version: 0.1.0
 * Sprint:  11 (site: campaign page and entry); 46 (the move)
 */
export const RECHECK = {
  title: "Re-check it yourself",
  hint: "Same account, same answer.",
  account: "Account",
  owner: "Owner program",
  field: "Field",
  value: "Value",
  slot: "Chain slot when read",
  exponent: "Exponent · confidence",
  anyRpc: "Any RPC works. The public devnet endpoint is rate-limited.",
  command: "Command",
  copy: "Copy",
  copied: "Copied.",
  copyBlocked: "The browser blocked copying: select the text and copy it.",
  run: "Re-check through this site's RPC",
  running: "Reading…",
  recorded: "Recorded by the program",
  reread: "Read again now",
  matches: "Same value: the account still shows what the program recorded.",
  consistent: "Consistent: the field moved only the way it can, and the result still holds.",
  differs: "Different: compare through another RPC before you trust either.",
  cannot: (note: string) => `A later read can't show the recorded value: ${note}.`,
  failed: "The re-check could not read through this RPC. Try again, or run a command below through another one.",
} as const;

export const POT = {
  title: "Split and pot",
  bakers: (n: number) => `${n} ${n === 1 ? "entry" : "entries"}`,
  noEntries: "No entries yet",
  onSide: (sol: string, side: string, unit = "SOL") => `${sol} ${unit} on ${side}`,
  prize: (sol: string, unit = "SOL") => `+ ${sol} ${unit} prize from the opening, on no side`,
  noPrize: "No prize: the team opened it for free.",
  pot: "Pot",
  empty: "No entries yet. The first wallet pays no fee if the pot ends one-sided.",
  oneSided: (full: string, empty: string) =>
    `Only ${full} has entries so far. If ${empty} stays empty, every entry is refunded: the first wallet in full, the others less the one-sided fee.`,
} as const;

export const ACTIVITY = {
  title: "Recent entries",
  hint: (n: number) => `From the campaign's last ${n} transactions, read on-chain`,
  history: "YES chance after each entry",
  point: (n: number, pct: number) => `after entry ${n}, ${pct}%`,
  firstEntry: "entry 1",
  lastEntry: (n: number) => `entry ${n}`,
  endLabel: (pct: number, yes = "YES") => `${yes} ${pct}%`,
  historyOf: (yes: string) => `${yes} chance after each entry`,
  readout: (n: number) => ` · after entry ${n}`,
  none: "No entries yet.",
  failed: "The recent entries could not be read now.",
  row: (side: string, sol: string) => `${side} ${sol} SOL`,
  refresh: "Read again",
} as const;
