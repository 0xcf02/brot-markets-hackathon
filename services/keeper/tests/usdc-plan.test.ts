/**
 * Purpose: the keeper's USDC rules, pure (Sprint 37, lane s37a): a recipient's ATA read as the program's payee.rs reads
 *          it; the recipients that go alone (escrowed, or whose ATA changed between reads, or refused for their escrow
 *          slots); every USDC step built with its token tail and, when asked, its escrow slots; the batch capped at 6
 *          (7 `settle_entry` with their tails exceed 1,232 bytes, 6 fit); a stored co-creator passed to the creator
 *          share; who a voucher's reclaim pays; the escrows' rent alert; the indexer's URL and its owed escrows read as
 *          hints. No cluster: the indexer is a local server on 127.0.0.1:4261.
 * Version: 0.1.0
 * Sprint:  37 (lane s37a)
 */
import { describe, expect, test } from "bun:test";
import { address, createNoopSigner, getAddressEncoder, type Address } from "@solana/kit";
import {
  ESCROW_RENT_FLOOR,
  SPL_TOKEN_PROGRAM_ID,
  SYSTEM_PROGRAM_ID,
  SettleMode,
  Status,
  escrowAddress,
  feeVaultAddress,
} from "@brot/sdk/read";
import { buildSettleEntry } from "@brot/sdk/tx";

import { loadConfig } from "../src/config";
import { wireSize, TX_BYTES } from "../src/landing";
import { planCampaign, type Step } from "../src/settle-plan";
import { buildUsdcStep, payoutsOf } from "../src/usdc-build";
import { seedFromIndexer } from "../src/usdc-escrows";
import { escrowRentLow, FEE_VAULT_RENT } from "../src/usdc-fee-vault-watch";
import { holdsRole } from "../src/reclaim-usdc";
import { USDC_SETTLE_BATCH, usdcLanding } from "../src/settle-usdc";
import { createUsdcState, flipped, observe } from "../src/usdc-state";
import { payeeOf, type TokenHeld } from "../src/usdc-token";
import { at, configWith, KEY } from "./kit/accounts";

const MINT = KEY(20);
const WALLET = KEY(21);
const OTHER = KEY(22);
const CAMPAIGN = KEY(23);
const token = (
  mint: Address,
  owner: Address,
  state: number,
  programOwner: string = SPL_TOKEN_PROGRAM_ID,
): TokenHeld => {
  const data = new Uint8Array(165);
  data.set(getAddressEncoder().encode(mint), 0);
  data.set(getAddressEncoder().encode(owner), 32);
  data[108] = state;
  return { owner: programOwner, data, lamports: 2_039_280n };
};

describe("a recipient's ATA, as the program reads it", () => {
  test("usable, the reserve (closed, never opened, another mint, not a token account), the escrow (frozen, given away)", () => {
    expect(payeeOf(token(MINT, WALLET, 1), WALLET, MINT)).toBe("usable");
    expect(payeeOf(null, WALLET, MINT)).toBe("reserve");
    expect(payeeOf(token(MINT, WALLET, 0), WALLET, MINT)).toBe("reserve");
    expect(payeeOf(token(OTHER, WALLET, 1), WALLET, MINT)).toBe("reserve");
    expect(payeeOf(token(MINT, WALLET, 1, SYSTEM_PROGRAM_ID), WALLET, MINT)).toBe("reserve");
    expect(payeeOf(token(MINT, WALLET, 2), WALLET, MINT)).toBe("escrow");
    expect(payeeOf(token(MINT, OTHER, 1), WALLET, MINT)).toBe("escrow");
  });

  test("who goes alone: an escrowed payout, an ATA whose state changed between reads, a refusal of the slots", () => {
    const s = createUsdcState();
    expect(observe(s, CAMPAIGN, WALLET, "usable")).toBe(false);
    expect(observe(s, CAMPAIGN, OTHER, "escrow")).toBe(true);
    expect(observe(s, CAMPAIGN, WALLET, "usable")).toBe(false);
    expect(observe(s, CAMPAIGN, WALLET, "escrow")).toBe(true); // changed: flips
    expect(observe(s, CAMPAIGN, WALLET, "usable")).toBe(true); // and stays alone
    flipped(s, KEY(24), WALLET);
    expect(observe(s, KEY(24), WALLET, "usable")).toBe(true);
  });
});

describe("a USDC step's accounts", () => {
  const steps: Step[] = [
    { kind: "settleEntry", campaign: CAMPAIGN, baker: WALLET },
    { kind: "creatorShare", campaign: CAMPAIGN, creator: WALLET, claim: false, coCreator: OTHER },
    { kind: "settlePrize", campaign: CAMPAIGN, recipient: WALLET },
    { kind: "sealedFee", campaign: CAMPAIGN, sponsor: WALLET },
    { kind: "sponsorPrize", campaign: CAMPAIGN, sponsor: WALLET },
    { kind: "voucherReclaim", voucher: CAMPAIGN, loader: WALLET },
    { kind: "collectFee", campaign: CAMPAIGN },
    { kind: "close", campaign: CAMPAIGN, rentPayer: WALLET, question: KEY(25) },
  ];

  test("every money step carries the token program and the mint; the escrow slots only when asked", async () => {
    for (const step of steps) {
      const plain = (await buildUsdcStep(step, MINT, new Set())).ix.accounts!.map((m) => m.address);
      expect(plain).toContain(SPL_TOKEN_PROGRAM_ID);
      expect(plain).toContain(MINT);
      expect(plain).not.toContain(SYSTEM_PROGRAM_ID);
      const payouts = payoutsOf(step);
      if (payouts.length === 0) continue;
      const held = (await buildUsdcStep(step, MINT, new Set(payouts.map((p) => p.wallet as string)))).ix.accounts!;
      const tail = held.slice(-payouts.length - 2).map((m) => m.address);
      const escrows = await Promise.all(payouts.map((p) => escrowAddress(p.source, p.wallet, MINT)));
      expect(tail).toEqual([SYSTEM_PROGRAM_ID, await feeVaultAddress(), ...escrows]);
    }
    expect(payoutsOf(steps[1]!).map((p) => p.wallet)).toEqual([WALLET, OTHER]);
    expect(payoutsOf(steps[5]!)).toEqual([{ wallet: WALLET, source: CAMPAIGN }]);
  });

  test("a batch is capped at 6: 6 `settle_entry` with their tails fit 1,232 bytes, 7 do not", async () => {
    expect(USDC_SETTLE_BATCH).toBe(6);
    const landing = { rpc: null as never, payer: createNoopSigner(KEY(26)), fees: null as never, dryRun: false };
    expect(usdcLanding({ ...landing, batchMax: 10 }).batchMax).toBe(6);
    expect(usdcLanding({ ...landing, batchMax: 4 }).batchMax).toBe(4);
    const entries = await Promise.all(
      Array.from({ length: 7 }, async (_, i) =>
        buildSettleEntry({ campaign: CAMPAIGN, baker: KEY(i), usdc: { mint: MINT } }),
      ),
    );
    expect(wireSize(landing.payer, entries.slice(0, 6)) <= TX_BYTES).toBe(true);
    expect(wireSize(landing.payer, entries) > TX_BYTES).toBe(true);
  });

  test("a stored co-creator is passed to the creator share, in SOL too; none when the campaign has none", () => {
    const c = { status: Status.Settling, settleMode: SettleMode.Split, creator: WALLET, creatorShare: 5n };
    const share = (over = {}) =>
      planCampaign(at(30, { ...c, ...over }), [], 0n, false).find((s) => s.kind === "creatorShare");
    expect(share({ coCreator: OTHER })).toEqual({
      kind: "creatorShare",
      campaign: KEY(30),
      creator: WALLET,
      claim: false,
      coCreator: OTHER,
    });
    expect(share()).toEqual({ kind: "creatorShare", campaign: KEY(30), creator: WALLET, claim: false });
    expect(Object.keys(share()!)).not.toContain("coCreator");
  });

  test("a voucher's reclaim pays its loader while it holds the role, the fee vault otherwise", () => {
    const config = configWith({ admin: KEY(27) });
    expect(holdsRole(KEY(27), config)).toBe(true);
    expect(holdsRole(WALLET, config)).toBe(false);
    const named = { ...config, roles: { ...config.roles, voucherAuthority: WALLET } };
    expect(holdsRole(WALLET, named)).toBe(true);
    expect(holdsRole(address("11111111111111111111111111111111"), config)).toBe(false);
  });
});

describe("the escrows' rent and the indexer's escrows", () => {
  test("escrow_rent_low below the floor above the fee vault's minimum, only once the config has a USDC mint", () => {
    const usdc = configWith({ usdcMint: MINT });
    const vault = (spare: bigint) => ({ lamports: FEE_VAULT_RENT + spare });
    expect(escrowRentLow(vault(ESCROW_RENT_FLOOR), usdc)).toBeNull();
    expect(escrowRentLow(vault(ESCROW_RENT_FLOOR - 1n), usdc)?.kind).toBe("escrow_rent_low");
    expect(escrowRentLow(vault(0n), configWith())).toBeNull(); // no mint: no escrow can be opened
    expect(escrowRentLow(null, usdc)).toBeNull();
  });

  test("KEEPER_INDEXER_URL must be loopback; absent, the keeper reads no escrow from it", () => {
    const base = { KEEPER_RPC_URL: "https://rpc.invalid/key", KEEPER_KEYPAIR: "/k.json" };
    expect(loadConfig(base).indexerUrl).toBeUndefined();
    expect(loadConfig({ ...base, KEEPER_INDEXER_URL: "http://127.0.0.1:4220" }).indexerUrl).toBe(
      "http://127.0.0.1:4220",
    );
    expect(() => loadConfig({ ...base, KEEPER_INDEXER_URL: "http://indexer.example:4220" })).toThrow("loopback");
  });

  test("the indexer's owed escrows are hints: every field an address or the row is skipped; a failure is logged", async () => {
    const rows = [
      { escrow: KEY(1), source: KEY(2), recipient: KEY(3), mint: MINT },
      { escrow: "not an address", source: KEY(2), recipient: KEY(3), mint: MINT },
      { escrow: KEY(4), source: KEY(2), recipient: 7, mint: MINT },
    ];
    const server = Bun.serve({ hostname: "127.0.0.1", port: 4261, fetch: () => Response.json({ items: rows }) });
    try {
      const state = createUsdcState();
      expect(await seedFromIndexer(state, "http://127.0.0.1:4261")).toBe(1);
      expect([...state.escrows.entries()]).toEqual([[KEY(1), { source: KEY(2), recipient: KEY(3), mint: MINT }]]);
    } finally {
      server.stop(true);
    }
    const logged: string[] = [];
    expect(await seedFromIndexer(createUsdcState(), "http://127.0.0.1:4262", (e) => void logged.push(e))).toBe(0);
    expect(logged).toEqual(["escrows-indexer-failed"]);
  });
});
