/**
 * Purpose: the Levain goals and the packages they unlock (Sprint 32; spec 1.0 §5.2, §9.4; flows §3.11;
 *          services/ledger/src/levain/goals.ts), for the credits authority: each Levain creator's counted volume, its
 *          distinct wallets and the level they reach, and for each creator above its record's level the `credits_set`
 *          package (the level's balances, the record's expiry, its revision as `expected_revision`), written to one
 *          new file, mode 0600. Nothing is signed or sent: the credits authority applies a package in the panel (Sprint
 *          33) with its own wallet. Sprint 25 merged `credits_set`'s SDK builder (`buildCreditsSet`, which takes the
 *          credits authority as its signer); turning a package into its instruction is the panel's, where that signer
 *          is, so the step here stays off and the file says so, and a test can still inject one (`buildPackage`). Read
 *          from one transaction of the indexer's file. Reads no RPC, holds no key.
 * Version: 0.1.1 (Sprint 25's builder merged, the step left to the panel; 0.1.0, one snapshot of the indexer's file)
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 *
 * Run: bun scripts/levain/goals.ts --cluster <devnet|mainnet|local> --indexer <indexer.sqlite> \
 *        --data-dir <the ledger's data directory> --out <dir>
 */
import { bdRegistryOf } from "../../services/ledger/src/bd/registry";
import { levainGoals, type Package } from "../../services/ledger/src/levain/goals";
import * as C from "../statements/common";

/** Builds a package's unsigned `credits_set`, as base64 bytes; injected by a caller that holds the signer's address. */
export type BuildPackage = (p: Package) => Promise<string>;

/** Off here: the panel (Sprint 33) builds each grant with `buildCreditsSet` (Sprint 25), its signer the authority. */
export const SDK_BUILD_PACKAGE: BuildPackage | null = null;
export const PACKAGE_STEP_OFF =
  "off: the panel builds each package's credits_set (buildCreditsSet, Sprint 25) with the credits authority's wallet";

export async function goalsCommand(argv: readonly string[], build: BuildPackage | null = SDK_BUILD_PACKAGE) {
  const flags = C.parseFlags(argv, [...C.INPUT_FLAGS, "out"], []);
  const out = C.need(flags, "out");
  const i = C.openInputs(flags);
  try {
    const g = i.snapshot((s) =>
      levainGoals({ ...{ indexer: i.indexer, prices: i.prices }, ...s, bds: bdRegistryOf(i.bd) }),
    );
    const packages =
      build === null
        ? g.packages
        : await Promise.all(g.packages.map(async (p) => ({ ...p, transaction: await build(p) })));
    const file = {
      kind: "brot-levain-packages/1",
      ...g,
      packages,
      transaction: build === null ? PACKAGE_STEP_OFF : "built",
    };
    const [path] = C.writeFiles(out, [{ name: `levain-packages-s${g.as_of_slot}.json`, text: C.jsonText(file) }]);
    const held = g.progress.filter((p) => p.held !== null).length;
    return [
      `Levain goals as of slot ${g.as_of_slot}: ${g.progress.length} creators, ${g.packages.length} package(s) to apply, ${held} held.`,
      `Transaction step: ${build === null ? PACKAGE_STEP_OFF : "built"}.`,
      `Written (mode 0600): ${path}`,
      "",
    ].join("\n");
  } finally {
    i.close();
  }
}

if (import.meta.main) await C.runCommand(() => goalsCommand(process.argv.slice(2)));
