/**
 * Purpose: the two captured MAINNET stake pools (JitoSOL's and bSOL's) of question 55 on the surfnet (Sprint 56, lane qp): their captured bytes
 *          (tests/fixtures `stakepool-jitosol` and `stakepool-bsol`, never edited) written back at their own addresses under the stake
 *          pool program with the epoch of their last update and a total grown by `bps` over the captured one, at the offsets
 *          the Borsh walk finds (tests/brot/questions-cake-pools.ts `poolOffsets`). The stake pool program's own update is not
 *          on an offline surfnet, so each epoch's update is this write.
 * Version: 0.1.1 (Sprint 58, lane qw: fixtures resolve from the file, not the cwd; 0.1.0)
 * Sprint:  56 (lane qp, Part A); 58
 */
import { readFileSync } from "node:fs";

import { address, getAddressEncoder, type Address } from "@solana/kit";

import { poolOffsets } from "../../../tests/brot/questions-cake-pools";
import { rentFor } from "../../validator/rpc";
import { fixturePath } from "../../validator/repo-path";
import { setAccount } from "../../validator/surfnet";
import type { QWorld } from "./world";

const STAKE_POOL_PROGRAM = "SPoo1Ku8WFXoNDMHPsrGSTSG1Y47rzgn41SLUNakuHy";
const index: Record<string, { address: string; owner: string }> = JSON.parse(
  readFileSync(fixturePath("index.json"), "utf8"),
);
export type Pool = { fixture: string; at: Address };
export const POOLS: [Pool, Pool] = [
  { fixture: "stakepool-jitosol", at: address(index["stakepool-jitosol"]!.address) },
  { fixture: "stakepool-bsol", at: address(index["stakepool-bsol"]!.address) },
];

const bytesOf = (a: Address) => Buffer.from(getAddressEncoder().encode(a) as Uint8Array);
/** The pools in a Cake's subject order: ascending by their addresses' bytes. */
export const poolOrder = (): [Pool, Pool] =>
  [...POOLS].sort((x, y) => Buffer.compare(bytesOf(x.at), bytesOf(y.at))) as [Pool, Pool];

/** What the captured bytes hold: total lamports and pool token supply at the last update's offsets. */
export function captured(pool: Pool) {
  const data = new Uint8Array(readFileSync(fixturePath(`${pool.fixture}.bin`)));
  const view = new DataView(data.buffer);
  const o = poolOffsets(data);
  return { data, view, o, total: view.getBigUint64(o.lastTotal, true), supply: view.getBigUint64(o.lastSupply, true) };
}

/** `pool` as the stake pool program leaves it after the update of `epoch`: the captured total grown by `bps`. */
export async function writePool(w: QWorld, pool: Pool, epoch: bigint, bps: bigint) {
  const { data, view, o, total, supply } = captured(pool);
  const grown = total + (total * bps) / 10_000n;
  view.setBigUint64(o.lastUpdate, epoch, true);
  view.setBigUint64(o.lastSupply, supply, true);
  view.setBigUint64(o.lastTotal, grown, true);
  view.setBigUint64(o.total, grown, true);
  await setAccount(w.rpc, pool.at, { lamports: await rentFor(w.rpc, data.length), data, owner: STAKE_POOL_PROGRAM });
}

const ledger = index;

/**
 * A captured account put on the surfnet at its own address (or at `at`), its bytes edited by `mutate` and its owner replaced by `owner`
 * when given: the third-party programs are not on an offline surfnet, so a counter that "moves" is a write.
 */
export async function putFixture(
  w: QWorld,
  name: string,
  o: { at?: Address; owner?: string; mutate?: (data: Uint8Array, view: DataView) => void } = {},
) {
  const data = new Uint8Array(readFileSync(fixturePath(`${name}.bin`)));
  o.mutate?.(data, new DataView(data.buffer));
  const entry = ledger[name]!;
  const at = o.at ?? (entry.address as Address);
  await setAccount(w.rpc, at, { lamports: await rentFor(w.rpc, data.length), data, owner: o.owner ?? entry.owner });
  return at;
}
