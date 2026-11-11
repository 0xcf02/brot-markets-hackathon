/**
 * Purpose: the summary's defence in depth on a USDC move's token tail (Sprint 29's open item 9, diff-audit I-4): the
 *          tail's third slot is derived here from the bytes themselves and must be the program's token account of the
 *          holder the instruction names: the campaign's token vault `["vault_token", campaign]` for a campaign's move,
 *          the voucher's or the SealedFee's `["vault_token", holder]`, the fee vault's `["fee_vault_token", mint]` for
 *          the sweep. The program refuses any other; the summary refusing it too means a front end that swapped it
 *          cannot get a wallet to sign it as trusted.
 * Version: 0.0.1
 * Sprint:  37b (the SDK and the site in USDC, switched off)
 *
 * Synchronous, as the summary is: the canonical bump is searched with the SDK's own SHA-256 and Kit's curve check, the
 * search `getProgramDerivedAddress` makes (tests/sdk/summary-vault.test.ts compares the two).
 */
import { AccountRole, getAddressDecoder, getAddressEncoder, isOffCurveAddress, type Address } from "@solana/kit";

import { BrotMarketsInstruction as B } from "../idl/generated/programs";
import { PROGRAM_ID, SEEDS, SPL_TOKEN_PROGRAM_ID } from "../read/constants";
import { ATA_PROGRAM_ID } from "../read/constants-v1";
import { sha256 } from "../read/math/sha256";

type Meta = { address: Address };
type Slots = Record<string, { address: string }>;

/** ASCII seeds as bytes, with no `TextEncoder` (Hermes, the SDK's portability rule): every seed here is ASCII. */
const utf8 = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));
const key = (at: string) => getAddressEncoder().encode(at as Address) as Uint8Array;
const MARKER = utf8("ProgramDerivedAddress");

/** The canonical program-derived address of `seeds` under `program` (bump 255 down), or `null` when none exists. */
export function findPdaSync(seeds: readonly Uint8Array[], program: Address = PROGRAM_ID): Address | null {
  const parts = [...seeds, new Uint8Array(1), key(program), MARKER];
  const length = parts.reduce((sum, p) => sum + p.length, 0);
  const bytes = new Uint8Array(length);
  let at = 0;
  const bumpAt = seeds.reduce((sum, s) => sum + s.length, 0);
  for (const part of parts) {
    bytes.set(part, at);
    at += part.length;
  }
  for (let bump = 255; bump >= 0; bump--) {
    bytes[bumpAt] = bump;
    const candidate = getAddressDecoder().decode(sha256(bytes));
    if (isOffCurveAddress(candidate)) return candidate;
  }
  return null;
}

/** The moves whose tail's third slot is the campaign's token vault (`campaignTail`). */
const CAMPAIGN_VAULT: readonly B[] = [
  B.UserOpenCampaign,
  B.UserOpenWithCredit,
  B.HouseOpenCampaign,
  B.UserJoinCampaign,
  B.SeederJoinCampaign,
  B.SponsorJoinCampaign,
  B.UserJoinWithVoucher,
  B.SponsorAddPrize,
  B.SettlePrize,
  B.SettleSponsorPrize,
  B.SettleEntry,
  B.SettleCreatorShare,
  B.CollectFee,
  B.CloseCampaign,
];

/** The program token account a USDC move's tail must carry third, from the instruction's own accounts and mint. */
export function expectedTailAccount(type: B, a: Slots, mint: Address): Address | null | undefined {
  const vaultOf = (holder: string | undefined) =>
    holder === undefined ? null : findPdaSync([utf8(SEEDS.vaultToken), key(holder)]);
  if (CAMPAIGN_VAULT.includes(type)) return vaultOf(a.campaign?.address);
  if (type === B.VoucherLoad || type === B.VoucherReclaim) return vaultOf(a.voucher?.address);
  if (type === B.SettleSealedFee) return vaultOf(a.sealedFee?.address);
  if (type === B.SweepFees) return findPdaSync([utf8(SEEDS.feeVaultToken), key(mint)]);
  return undefined;
}

/** A tail's shape: the SPL Token program and the mint read-only, every other account writable (Sprint 29). */
export function tailShapeProblem(tail: readonly (Meta & { role: AccountRole })[], length: number): string | null {
  if (tail.length !== length) return `a USDC move takes ${length} token accounts after its own`;
  if (tail[0].address !== SPL_TOKEN_PROGRAM_ID || tail[0].role !== AccountRole.READONLY)
    return "the token tail does not start with the SPL Token program";
  if (tail[1].role !== AccountRole.READONLY) return "the token tail's mint is not read-only";
  return tail.slice(2).some((t) => t.role !== AccountRole.WRITABLE) ? "a token account is not plain writable" : null;
}

/**
 * Why the tail's third slot is not the program's own token account for this move, or `null`. Called once the tail's
 * shape passed (the token program first, the mint second, at least three accounts).
 */
export function tailVaultProblem(type: B, a: Slots, tail: readonly Meta[]): string | null {
  const expected = expectedTailAccount(type, a, tail[1].address);
  if (expected === undefined) return null;
  if (expected === null || tail[2]?.address !== expected) {
    const whose = type === B.SweepFees ? "the fee vault's token account for this mint" : "the holder's token vault";
    return `the token tail's third account is not ${whose} (${expected ?? "none derivable"})`;
  }
  return payerAtaProblem(type, a, tail);
}

/** The signer whose USDC account pays a move, by the slot that names it (the fix round, red team 10). */
const PAYER_SLOT: Partial<Record<B, string>> = {
  [B.UserOpenCampaign]: "creator",
  [B.UserJoinCampaign]: "baker",
  [B.SeederJoinCampaign]: "seeder",
  [B.SponsorAddPrize]: "sponsor",
  [B.SponsorJoinCampaign]: "sponsor",
  [B.UserJoinWithVoucher]: "baker",
};

/**
 * A move paid from a signer's USDC account names that signer's own ATA fourth (derived here, as the vault is), so the
 * words "from its USDC account" are a fact. The program's `TransferChecked` takes the signer as authority anyway.
 * Payouts are not derived here: the program pays a recipient's own ATA only (`TokenAccountMismatch`).
 */
function payerAtaProblem(type: B, a: Slots, tail: readonly Meta[]): string | null {
  const slot = PAYER_SLOT[type];
  const owner = slot ? a[slot]?.address : undefined;
  if (!owner || tail.length < 4) return null;
  const ata = findPdaSync([key(owner), key(SPL_TOKEN_PROGRAM_ID), key(tail[1].address)], ATA_PROGRAM_ID);
  return tail[3].address === ata ? null : `the token tail's fourth account is not ${owner}'s own USDC account (${ata})`;
}
