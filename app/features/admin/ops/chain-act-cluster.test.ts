/**
 * Purpose: the team panel's summary of the four role instructions is told the site's cluster (the delta red team's D-1,
 *          Sprint 55's train fix round): `admin_set_roles` built for devnet (with `LedgerRules`) is trusted on a devnet
 *          site and built for mainnet (bare, four accounts) on a mainnet site, in a direct act's and a proposal's summary;
 *          a build for the other cluster is untrusted, and the false "the program refuses it" line never reaches mainnet.
 * Version: 0.1.0
 * Sprint:  55 (train fix round)
 */
import { describe, expect, test } from "bun:test";
import {
  address,
  appendTransactionMessageInstruction,
  createNoopSigner,
  createTransactionMessage,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  type Blockhash,
} from "@solana/kit";
import type { Cluster } from "@brot/sdk/read";
import { buildAcceptAdmin, buildSetRoles, buildSetTeam, buildTransferAdmin, type ReadyMessage } from "@brot/sdk/tx";

import { describeProposal } from "./chain-act";

const ADMIN = address(`${"1".repeat(31)}A`);
const KEY = address(`${"1".repeat(31)}B`);
const admin = createNoopSigner(ADMIN);

const messageOf = (ix: Parameters<typeof appendTransactionMessageInstruction>[0]): ReadyMessage =>
  pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(admin, m),
    (m) =>
      setTransactionMessageLifetimeUsingBlockhash(
        { blockhash: "11111111111111111111111111111111" as Blockhash, lastValidBlockHeight: 1n },
        m,
      ),
    (m) => appendTransactionMessageInstruction(ix, m),
  ) as ReadyMessage;

const roles = {
  creditsAuthority: KEY,
  houseOpener: address("11111111111111111111111111111111"),
  voucherAuthority: KEY,
};
const builders = (cluster: Cluster) => ({
  setRoles: () => buildSetRoles({ admin, roles, cluster }),
  setTeam: () => buildSetTeam({ admin, team: [KEY], cluster }),
  transfer: () => buildTransferAdmin({ admin, newAdmin: KEY, cluster }),
  accept: () => buildAcceptAdmin({ newAdmin: admin, cluster }),
});

describe("the panel's summary of a role act is told the site's cluster", () => {
  for (const cluster of ["devnet", "mainnet"] as const) {
    for (const [name, build] of Object.entries(builders(cluster))) {
      test(`${name} built for ${cluster} is trusted on a ${cluster} site`, async () => {
        const ix = await build();
        const p = await describeProposal(ix, messageOf(ix), ADMIN, cluster);
        expect(p.trusted).toBe(true);
        expect(p.lines.join("\n")).not.toContain("the program refuses it");
      });
    }
  }

  test("a mainnet site never says the program refuses a bare role act, and devnet's five accounts are not its form", async () => {
    const bare = await buildSetRoles({ admin, roles, cluster: "mainnet" });
    expect(bare.accounts?.length).toBe(4);
    const onMainnet = await describeProposal(bare, messageOf(bare), ADMIN, "mainnet");
    expect(onMainnet.trusted).toBe(true);
    expect(onMainnet.lines.join("\n")).not.toContain("NotEnoughAccountKeys");
    const five = await buildSetRoles({ admin, roles, cluster: "devnet" });
    expect(five.accounts?.length).toBe(5);
    expect((await describeProposal(five, messageOf(five), ADMIN, "mainnet")).trusted).toBe(false);
    expect((await describeProposal(bare, messageOf(bare), ADMIN, "devnet")).trusted).toBe(false);
  });

  test("the default is the site's own cluster (SITE_CLUSTER)", async () => {
    const { SITE_CLUSTER } = await import("@/lib/config");
    const ix = await buildSetRoles({ admin, roles, cluster: SITE_CLUSTER });
    expect((await describeProposal(ix, messageOf(ix), ADMIN)).trusted).toBe(true);
  });
});
