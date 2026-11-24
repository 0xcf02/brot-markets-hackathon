/**
 * Purpose: the regression proof's captured layer (QUESTION-FORMATS-SPEC 1.0.2 section 15; Sprint 45): every campaign
 *          the v5 devnet program held when tests/fixtures/campaigns-v5.json was captured, whatever its status and kind,
 *          settles on this tree's devnet build exactly as on the bytes deployed (the captured ProgramData's ELF): driven
 *          from where it stands to its close and both sweeps in two LiteSVM worlds (`regression-v5-drive.ts`), an open
 *          price campaign also with its feed updated after the deadline; every result, event (decoded and raw) and
 *          tracked account compared after every step. A guard shows the comparison catches one lamport. The byte-0 check
 *          and the P-1 guard (`regression-v5-synthetic.test.ts`) hold on any capture, one taken after the upgrade too.
 *          Re-run it on a fresh capture (`bun scripts/capture-fixtures-campaigns.ts`) before every devnet upgrade;
 *          since Sprint 48 it runs on every capture set on disk, the latest and the one before it, each against its
 *          own deployed bytes. Needs the SBF build (devnet). Filter: `bun test tests/ -t "the regression proof, captured"`.
 * Version: 0.3.0 (Sprint 48: both capture sets; 0.2.0, Sprint 45's fix round: any status and kind; the byte recorded;
 *          a P-1-independent guard)
 * Sprint:  45 (the regression proof); 48
 */
import { describe, expect, test } from "bun:test";
import { lamports, type Address } from "@solana/kit";

import { vaultAddress } from "@brot/sdk/read";

import { bytesOf, captures, deployedPredatesP1, pairOf, unverified } from "./regression-v5-capture";
import { driveCaptured, scenariosOf } from "./regression-v5-drive";

const P1_BYTE = 765;

for (const c of captures())
  describe(`the regression proof, captured (${c.set.name}, slot ${c.slot})`, () => {
    test("the capture is exactly the one its record hashes, the deployed ELF included", () => {
      expect(unverified(c)).toEqual([]);
      expect(c.accounts[c.program.programData]?.role).toBe("program-data");
    });

    test("each campaign holds the P-1 byte the capture recorded, and 0 under a program that predates P-1", () => {
      for (const k of c.campaigns) {
        expect(c.accounts[k.address]!.role).toBe("campaign");
        const byte = bytesOf(k.address, c.set)[P1_BYTE];
        if (k.p1Byte !== undefined) expect(byte).toBe(k.p1Byte);
        // Only P-1's opening writes the byte, so under a deployed program that predates it none can hold 1.
        if (deployedPredatesP1(c)) expect(byte).toBe(0);
      }
    });

    test("the comparison sees a difference: one lamport more in one world fails the drive", async () => {
      const k = c.campaigns[0];
      if (!k) return;
      const pair = await pairOf(c);
      const vault = await vaultAddress(k.address as Address);
      const account = pair.built.client.svm.getAccount(vault);
      if (!account.exists) throw new Error("no vault");
      pair.built.client.svm.setAccount({ ...account, address: vault, lamports: lamports(account.lamports + 1n) });
      await expect(driveCaptured(pair, k.address as Address, "captured")).rejects.toThrow(/differs/);
    });

    for (const k of c.campaigns) {
      for (const scenario of scenariosOf(k.kind, k.status)) {
        const name = `kind ${k.kind}, status ${k.status}, currency ${k.currency}`;
        test(`${k.address} (${name}), ${scenario}: settles on the new build exactly as on the deployed bytes`, async () => {
          const pair = await pairOf(c);
          const trace = await driveCaptured(pair, k.address as Address, scenario);
          expect(trace).toContain("close_campaign");
          console.log(`${k.address} ${scenario}: ${trace.join("; ")}`);
        }, 60_000);
      }
    }
  });
