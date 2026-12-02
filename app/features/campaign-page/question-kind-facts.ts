/**
 * Purpose: what the site shows of the seven question kinds that have a page since Sprint 55 (QUESTION-FORMATS-SPEC 1.0.8 section 3.3; kinds 11 to 15, 17
 *          and 18, the house demonstrations of Sprints 53 and 54): per kind its owner program and the field its reader reads (`QUESTION_READER`, the
 *          proof panel's "how it is read"), its card label and tile letter (`QUESTION_CARD`), the bytes a re-check fetches and how to read them
 *          (`QUESTION_SLICE`, `QUESTION_DECODE`) and one line for a victory and the home page (`QUESTION_LINE`). Kind 16 (a balance anyone can lower)
 *          has no page. Data only, so a kind added later is one row here. The offsets are the SDK's own constants (`DAMM_FEES_AT`, ...), which tests/sdk
 *          holds to the program's readers.
 * Version: 0.1.0
 * Sprint:  55 (lane qw)
 *
 * [PROP] Every sentence here is this lane's proposal for Ronaldo; a page shows one only for a campaign of its kind, which the program opens only while
 * the kind's bit of `kinds_enabled` is on (the bits stay off on devnet), and the creation box offers none of these kinds. Words: never "market",
 * "bet", "devnet" or "race"; a house demonstration is said to be one ("Demo: Brot controls this account", the catalogue's own words).
 */
import {
  AMM_LOCKED_LP_AT,
  AMM_V1_PROGRAM_ID,
  CLMM_FEES_AT,
  DAMM_FEES_AT,
  DAMM_V2_PROGRAM_ID,
  DBC_PROGRAM_ID,
  HUB_BURN_AT,
  HUB_PROGRAM_ID,
  KAMINO_VAULT_AT,
  KAMINO_VAULT_PROGRAM_ID,
  PEPPER_CURVE_AT,
  PEPPER_CURVE_PROGRAM_ID,
  RAYDIUM_CLMM_DEVNET_PROGRAM_ID,
} from "@brot/sdk/read";

import type { RenderedQuestionKind } from "./kind-names";

type Names = RenderedQuestionKind;
const at = (n: number) => n.toLocaleString("en-US");

export const QUESTION_READER: Record<Names, { owner: string; ownerId: string; field: string }> = {
  "damm-fees": {
    owner: "Meteora DAMM v2",
    ownerId: DAMM_V2_PROGRAM_ID,
    field: `total_protocol_a_fee and total_protocol_b_fee (u64 at bytes ${DAMM_FEES_AT.protocolA} and ${DAMM_FEES_AT.protocolB}), on the pool's wrapped-SOL side`,
  },
  "amm-locked-lp": {
    owner: "Meteora's older pool program",
    ownerId: AMM_V1_PROGRAM_ID,
    field: `total_locked_lp (u64 at byte ${AMM_LOCKED_LP_AT})`,
  },
  "clmm-fees": {
    owner: "A concentrated-liquidity pool program (Raydium's, PancakeSwap's or Stabble's)",
    ownerId: RAYDIUM_CLMM_DEVNET_PROGRAM_ID,
    field: `total_fees_token_0 and total_fees_token_1 (u64 at bytes ${at(CLMM_FEES_AT.fees0)} and ${at(CLMM_FEES_AT.fees1)}), on the pool's wrapped-SOL side`,
  },
  "curve-within": {
    owner: "Meteora DBC",
    ownerId: DBC_PROGRAM_ID,
    field: "the curve's finish time against its start plus the window the question names",
  },
  "pepper-curve": {
    owner: "pepper_curve",
    ownerId: PEPPER_CURVE_PROGRAM_ID,
    field: `phase (u8 at byte ${PEPPER_CURVE_AT.phase}) and graduated_at (i64 at byte ${PEPPER_CURVE_AT.graduatedAt})`,
  },
  "kamino-vault-fees": {
    owner: "Kamino Vaults",
    ownerId: KAMINO_VAULT_PROGRAM_ID,
    field: `cumulative_perf_fees_sf (u128 at byte ${at(KAMINO_VAULT_AT.perfFees)}), whole token units`,
  },
  "hub-burns": {
    owner: "The buyback hub",
    ownerId: HUB_PROGRAM_ID,
    field: `total_hub_burned (u64 at byte ${HUB_BURN_AT.totalHubBurned})`,
  },
};

export const QUESTION_CARD: Record<Names, { label: string; long: string; tile: string }> = {
  "damm-fees": { label: "Pool fees", long: "A pool's protocol fees reach a number", tile: "F" },
  "amm-locked-lp": { label: "Locked LP", long: "Liquidity locked in Meteora's older pool", tile: "O" },
  "clmm-fees": { label: "Pool fees", long: "A concentrated-liquidity pool's fees reach a number", tile: "Q" },
  "curve-within": { label: "Fast graduation", long: "A launch curve fills within a window", tile: "W" },
  "pepper-curve": { label: "Graduation", long: "A pepper_curve token graduates", tile: "R" },
  "kamino-vault-fees": { label: "Vault fees", long: "A vault's performance fees reach a number", tile: "Y" },
  "hub-burns": { label: "Buyback burn", long: "The buyback burns a number of tokens", tile: "H" },
};

/** The bytes a re-check fetches ([offset, length]); the sided pools and the curves are read whole-field below, so a slice would hide a side. */
export const QUESTION_SLICE: Record<Names, readonly [number, number] | null> = {
  "damm-fees": [DAMM_FEES_AT.protocolA, 16], // protocol A u64 · protocol B u64
  "amm-locked-lp": [AMM_LOCKED_LP_AT, 8], // total_locked_lp u64
  "clmm-fees": [CLMM_FEES_AT.fees0, 24], // total_fees_token_0 u64 · total_reserve_fees_token_0 · total_fees_token_1 u64 at +16
  "curve-within": [240, 112], // quote_reserve u64 … finish_curve_timestamp u64 at 344, as kind 5's
  "pepper-curve": [PEPPER_CURVE_AT.phase, 122], // phase at 72 … graduated_at at 186 (8 bytes)
  "kamino-vault-fees": null, // a 62,552-byte account: the counter is at 58,512, so the whole account is fetched
  "hub-burns": [HUB_BURN_AT.totalHubBurned, 8], // total_hub_burned u64
};

export const QUESTION_DECODE: Record<Names, string> = {
  "damm-fees":
    "Bytes 0–7: total_protocol_a_fee · 8–15: total_protocol_b_fee (u64, little-endian, in each token's base units). The question reads the side whose mint is wrapped SOL. It only grows.",
  "amm-locked-lp": "Bytes 0–7: total_locked_lp (u64, little-endian, in LP units).",
  "clmm-fees":
    "Bytes 0–7: total_fees_token_0 (u64, little-endian) · 16–23: total_fees_token_1 (the counter at byte 1,048). The question reads the side whose mint is wrapped SOL.",
  "curve-within":
    "Bytes 0–7: quote_reserve (u64, lamports raised) · byte 68: the stage (0 on the curve, 1 to 3 completed) · 104–111: finish_curve_timestamp. The question is YES only if the curve completed within the window after its launch.",
  "pepper-curve":
    "Byte 0: phase (0 on the curve, 1 full, 2 graduated) · bytes 114–121: graduated_at (i64, the second its keeper stamped). Brot launches the curve but does not run that keeper.",
  "kamino-vault-fees":
    "cumulative_perf_fees_sf is a u128 at byte 58,512 with 60 fractional bits: the counter in whole token units is that number shifted right by 60. The SDK's readKaminoVaultFees does it.",
  "hub-burns": "Bytes 0–7: total_hub_burned (u64, little-endian, in the token's base units).",
};

/** One line for the home page and a victory: what the kind is, in words. */
export const QUESTION_LINE: Record<Names, string> = {
  "damm-fees": "A pool's protocol fees, read from the pool itself.",
  "amm-locked-lp": "Locked liquidity, read from the older pool itself.",
  "clmm-fees": "A pool's fees, read from the pool itself.",
  "curve-within": "A launch curve's finish time, read from the curve itself.",
  "pepper-curve": "A pepper_curve token's graduation, read from the curve itself.",
  "kamino-vault-fees": "A vault's performance fees, read from the vault itself.",
  "hub-burns": "The buyback's burned total, read from the hub's own record.",
};
