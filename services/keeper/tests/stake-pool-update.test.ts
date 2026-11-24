/**
 * Purpose: the keeper's update of an SPL stake pool (src/stake-pool-update.ts; Sprint 47, lane qs) is a devnet
 *          cranker's, held to its captured transactions, pool and validator list (tests/fixtures/cake-tx/): the
 *          pool's keys and last update epoch from its bytes, the list's four validators, their stake and transient
 *          PDAs, `UpdateValidatorListBalance` and then `UpdateStakePoolBalance` with `CleanupRemovedValidatorEntries`,
 *          each with the same data, accounts and flags; a pool with no validator sends only the second transaction.
 * Version: 0.1.0
 * Sprint:  47 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { address } from "@solana/kit";

import { listedValidators, poolKeys, poolUpdateGroups } from "../src/stake-pool-update";
import { capturedShape, capturedTx, compiledShape } from "./kit/tx-shape";

const POOL = address("azFVdHtAJN8BX3sbGAYkXvtdjdrT5U6rj9rovvUFos9");
const bytesOf = (name: string) => Uint8Array.from(Buffer.from(capturedTx(name).value.data[0], "base64"));
const pool = bytesOf("pool.json");
const list = bytesOf("validator-list.json");
const SPL = "SPoo1Ku8WFXoNDMHPsrGSTSG1Y47rzgn41SLUNakuHy";
const splOnly = (name: string) => capturedShape(name).filter((ix) => ix.program === SPL);
const payerOf = (name: string) => address(capturedTx(name).transaction.message.accountKeys[0]);

describe("a devnet pool's update, as its cranker sends it", () => {
  test("the pool's keys and the list's validators", () => {
    const keys = poolKeys(pool)!;
    expect(keys.validatorList).toBe(address("aEP3DRe8ssFXDFokXiNMo4UXLhpL7LEPVbneUsfqeaJ"));
    expect(keys.reserve).toBe(address("aRkys1kVHeysrcn9bJFat9FkvoyyYD8M1kK286X3Aro"));
    expect(keys.tokenProgram).toBe(address("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"));
    expect(keys.lastUpdateEpoch).toBeGreaterThan(1_000n);
    expect(listedValidators(list).length).toBe(4);
    expect(poolKeys(new Uint8Array(611))).toBeNull();
    expect(() => listedValidators(list.subarray(0, 9 + 73))).toThrow("fewer than");
  });

  test("UpdateValidatorListBalance, then the pool's balance with the cleanup, byte for byte", async () => {
    const groups = await poolUpdateGroups(POOL, poolKeys(pool)!, listedValidators(list));
    expect(groups.length).toBe(2);
    expect(compiledShape(payerOf("pool-list.json"), groups[0]!)).toEqual(splOnly("pool-list.json"));
    expect(compiledShape(payerOf("pool-balance.json"), groups[1]!)).toEqual(splOnly("pool-balance.json"));
  });

  test("five validators an instruction, each chunk from its own start index; none for an empty list", async () => {
    const one = listedValidators(list)[0]!;
    const many = Array.from({ length: 7 }, () => one);
    const groups = await poolUpdateGroups(POOL, poolKeys(pool)!, many);
    expect(groups.length).toBe(3);
    expect(groups[0]![0]!.accounts!.length).toBe(7 + 10);
    expect(Array.from(groups[1]![0]!.data!)).toEqual([6, 5, 0, 0, 0, 0]);
    expect((await poolUpdateGroups(POOL, poolKeys(pool)!, [])).length).toBe(1);
  });
});
