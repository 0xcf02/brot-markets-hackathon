/**
 * Purpose: the Crumbs snapshot for the airdrop list (Sprint 32; spec 1.0 §9.3: "taken on 2027-03-16: a draft, not a
 *          promise"; services/ledger/src/crumbs/snapshot.ts): each wallet's Crumbs earned before the cutoff
 *          (2027-03-16T00:00:00Z), redeemed and left, written to one new file, mode 0600, for the team only: a balance is
 *          its owner's alone, so the file is never served or published, and its summary prints counts only. `--at`
 *          names another cutoff for a rehearsal: its file is named `crumbs-rehearsal-…` and says so inside (the privacy
 *          review: no rehearsal is mistaken for the snapshot). Refused until the indexer's chain time reaches the cutoff;
 *          read from one transaction of the indexer's file. Reads no RPC, holds no key and signs nothing.
 * Version: 0.1.0 (the review: a rehearsal is marked; one snapshot of the indexer's file)
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 *
 * Run: bun scripts/crumbs/snapshot.ts --cluster <devnet|mainnet|local> --indexer <indexer.sqlite> --data-dir <dir> \
 *        --out <dir> [--at <ISO time>]
 */
import { SNAPSHOT_AT } from "../../services/ledger/src/crumbs/rules";
import { crumbsSnapshot } from "../../services/ledger/src/crumbs/snapshot";
import { timeOfIso } from "../../services/ledger/src/statements/time";
import * as C from "../statements/common";

export const REHEARSAL = "a rehearsal at another cutoff: not the snapshot of 2027-03-16";

export async function snapshotCommand(argv: readonly string[]): Promise<string> {
  const flags = C.parseFlags(argv, [...C.INPUT_FLAGS, "out", "at"], []);
  const at = timeOfIso(typeof flags.at === "string" ? flags.at : SNAPSHOT_AT);
  const rehearsal = at !== timeOfIso(SNAPSHOT_AT);
  const out = C.need(flags, "out");
  const i = C.openInputs(flags);
  try {
    const s = i.snapshot((p) =>
      crumbsSnapshot({ ...{ indexer: i.indexer, prices: i.prices, crumbs: i.crumbs }, ...p, at }),
    );
    const file = rehearsal ? { ...s, rehearsal: REHEARSAL } : s;
    const name = `crumbs-${rehearsal ? "rehearsal" : "snapshot"}-${s.at.slice(0, 10)}-s${s.as_of_slot}.json`;
    const [path] = C.writeFiles(out, [{ name, text: C.jsonText(file) }]);
    const what = rehearsal ? `Crumbs rehearsal at ${s.at} (${REHEARSAL})` : `Crumbs snapshot at ${s.at} (${s.draft})`;
    return `${what}: ${s.wallets.length} wallets. Written (mode 0600): ${path}\n`;
  } finally {
    i.close();
  }
}

if (import.meta.main) await C.runCommand(() => snapshotCommand(process.argv.slice(2)));
