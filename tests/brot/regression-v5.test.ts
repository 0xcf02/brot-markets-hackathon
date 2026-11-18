/**
 * Purpose: the regression proof (QUESTION-FORMATS-SPEC 1.0.2 section 15; Sprint 45): every campaign the v5 devnet
 *          program held open when tests/fixtures/campaigns-v5.json was captured settles on this tree's devnet build exactly
 *          as on the bytes deployed (the captured ProgramData's ELF): each driven to its close and both sweeps in two
 *          LiteSVM worlds, once on its captured accounts (the reader's own answer) and once with its feed updated just
 *          after the deadline (NO), every result, event and tracked account compared after every step. Each captured
 *          campaign holds P-1's byte at 0, so today's rule applies to it on the new binary. Re-run it on a fresh capture
 *          (`bun scripts/capture-fixtures-campaigns.ts`) at every later sprint. Needs the SBF build (devnet).
 *          Filter: `bun test tests/ -t "the regression proof"`.
 * Version: 0.1.0
 * Sprint:  45 (the regression proof)
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import { decodeCampaign, PROGRAM_ID } from "@brot/sdk/read";

import { drive, type Scenario } from "./regression-v5-drive";
import { both, bytesOf, capture, pairOf, unverified } from "./regression-v5-kit";

const c = capture();
const P1_BYTE = 765;

describe("the regression proof", () => {
  test("the capture is exactly the one its index hashes, the deployed ELF included", () => {
    expect(unverified(c)).toEqual([]);
    expect(c.campaigns.length).toBeGreaterThan(0);
  });

  test("every captured campaign holds P-1's byte at 0: today's rule, on either binary", () => {
    for (const { address } of c.campaigns) {
      expect(c.accounts[address]!.role).toBe("campaign");
      expect(bytesOf(address)[P1_BYTE]).toBe(0);
    }
  });

  test("the comparison sees a difference: the same campaign holding P-1's byte at 1 settles otherwise on the new build", async () => {
    // A campaign with an opening fee: a stale feed is today an outside cause (Brot keeps it), under the byte a house
    // failure (it goes back). Both worlds hold the byte; only the new build reads it, so the proof must refuse.
    const stored = (address: string) => decodeCampaign({ owner: PROGRAM_ID, data: bytesOf(address) });
    const paid = c.campaigns.find((k) => stored(k.address).openingFeeLamports > 0n);
    if (!paid) throw new Error("no captured campaign holds an opening fee");
    const pair = await pairOf(c);
    both(pair, (client) => {
      const account = client.svm.getAccount(paid.address as Address);
      if (!account.exists) throw new Error("no campaign");
      const data = new Uint8Array(account.data);
      data[P1_BYTE] = 1;
      client.svm.setAccount({ ...account, address: paid.address as Address, data });
    });
    await expect(drive(c, pair, paid.address as Address, "captured")).rejects.toThrow(/differ/);
  });

  for (const campaign of c.campaigns) {
    for (const scenario of ["captured", "after"] as Scenario[]) {
      const name = `kind ${campaign.kind}, status ${campaign.status}, currency ${campaign.currency}`;
      test(`${campaign.address} (${name}), ${scenario}: settles on the new build exactly as on the deployed bytes`, async () => {
        const pair = await pairOf(c);
        const trace = await drive(c, pair, campaign.address as Address, scenario);
        expect(trace).toContain("close_campaign");
        console.log(`${campaign.address} ${scenario}: ${trace.join("; ")}`);
      }, 60_000);
    }
  }
});
