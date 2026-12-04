/**
 * Purpose: the re-check panel's commands (BR-23, "Anyone can re-check. Same account, same answer"; proposal §2.9): one
 *          JSON-RPC request that fetches the bytes the reader reads, at the reader's offsets, through any RPC; the
 *          Solana CLI's dump of the same account; and the SDK's `recheck(campaign, rpcUrl)` for a recorded result.
 *          Each command names only public data: the account, the campaign and an RPC URL with no key.
 * Version: 0.2.1 (Sprint 46's fix round: a share's request unfiltered, for the total; 0.2.0, Sprint 46: the Clock by
 *          `getEpochInfo`, a stake share by `getVoteAccounts`)
 * Sprint:  11 (site: campaign page and entry); 46
 *
 * Offsets follow the program's readers (programs/brot-markets/src/readers/*.rs) and the SDK's copies of them: a
 * `PriceUpdateV2` with Full verification has its price at byte 73; a classic mint its supply at 36 after the mint
 * authority's 36 bytes; a DAMM v2 pool its permanently locked liquidity at 552. A stake pool is Borsh with options,
 * so its field moves and the whole account is fetched; the epoch stake is a syscall, shown by `getVoteAccounts`.
 */
import { QUESTION_DECODE, QUESTION_SLICE } from "./question-kind-facts";
import type { KindName } from "./proof";

export type Command = { label: "curl" | "Solana CLI" | "SDK"; text: string };

/** The bytes each reader reads: [offset, length], or the whole account. */
export const SLICE: Record<KindName, readonly [number, number] | null> = {
  price: [73, 28], // price i64 · confidence u64 · exponent i32 · publish time i64
  burn: [0, 44], // mint authority COption (4 + 32) · supply u64 at 36
  lock: [552, 16], // permanent_lock_liquidity u128
  pool: null,
  stake: null,
  curve: [240, 112], // quote_reserve u64 · … · migration_progress u8 at 308 · … · finish_curve_timestamp u64 at 344
  checkins: null,
  average: null,
  close: [73, 36], // price i64 · confidence u64 · exponent i32 · publish time i64 · previous publish time i64
  clock: null,
  "stake-share": null,
  cake: null,
  ...QUESTION_SLICE,
};

/** How to read the fetched bytes, per kind. */
export const DECODE: Record<KindName, string> = {
  price: "Bytes 0–7: price (i64, little-endian) · 8–15: confidence · 16–19: exponent · 20–27: publish time.",
  burn: "Bytes 0–3: mint authority tag (0 = revoked, so the supply cannot grow) · 36–43: supply (u64, little-endian, base units).",
  lock: "Bytes 0–15: the liquidity locked for good (u128, little-endian). It only grows.",
  pool: "The pool's last_epoch_total_lamports (u64) follows its optional fields: the SDK's readStakePool walks them.",
  stake:
    "activatedStake is the vote account's stake this epoch, in lamports; the program reads it with sol_get_epoch_stake.",
  curve:
    "Bytes 0–7: quote_reserve (u64, lamports raised) · byte 68: the stage (0 on the curve, 1 to 3 completed) · 104–111: finish_curve_timestamp (u64, the second it completed).",
  average:
    "The campaign's PoolWindow (PDA [\"pool_window\", campaign]) holds the 12 edges' cumulative prices and stamps; the SDK's recheck recomputes the median of the 11 averages from it.",
  close:
    "Read the update the resolution event names. Bytes 0–7: price · 8–15: confidence · 16–19: exponent · 20–27: publish time (at or after the deadline) · 28–35: the previous publish time (before it).",
  checkins:
    "After SPL Record's 33-byte header: byte 96 the mainnet time the mirror last saw (i64); from byte 112, 34 bytes per day, the count (u16) then its SHA-256 digest. `bun services/checkin-mirror/src/verify.ts CYL5Dkz6maPWNNpSCfGtJajvpt8nXcePaMKceiVvgbZr` checks every day against mainnet.",
  // Sprint 46 [PROP]: the Clock and a stake share read nothing from account bytes to resolve.
  clock:
    "absoluteSlot is the network's slot and epoch its epoch, from the Clock the program reads; a slot target is compared with the slot, an epoch target with the epoch.",
  // Sprint 47 [PROP]: kind 19 records its Cake's winning answers, never a measured value.
  cake: "The Cake (2,048 bytes): byte 6 its state (0 open, 1 resolved, 2 void), byte 7 its void reason; its records follow its subjects, and the SDK's viewCake decodes them all.",
  // The fix round (coordinator L5, red team L5): every vote account is fetched, so the total can be summed.
  "stake-share":
    "The entry whose votePubkey is this account holds its stake this epoch in activatedStake, in lamports; the network's total is activatedStake summed over every entry, current and delinquent, as whole numbers (a float loses lamports past 2^53). The program reads both with sol_get_epoch_stake and compares stake × 10,000 with the target in bps × the total.",
  // Sprint 55 [PROP]: the seven question kinds' pages (./question-kind-facts.ts).
  ...QUESTION_DECODE,
};

const cliUrl = (rpcUrl: string, cluster: string) =>
  cluster === "devnet" && rpcUrl.includes("api.devnet.solana.com") ? "devnet" : rpcUrl;

/** The three commands for `kind`'s account, through `rpcUrl`. */
export function recheckCommands(a: {
  kind: KindName;
  account: string;
  campaign: string;
  rpcUrl: string;
  cluster: string;
}): Command[] {
  const slice = SLICE[a.kind];
  const stake = a.kind === "stake" || a.kind === "stake-share";
  // A share needs the network's total too, so its request names no vote account.
  const filter = a.kind === "stake-share" ? "" : `"votePubkey":"${a.account}",`;
  const body = stake
    ? `{"jsonrpc":"2.0","id":1,"method":"getVoteAccounts","params":[{${filter}"commitment":"confirmed"}]}`
    : a.kind === "clock"
      ? `{"jsonrpc":"2.0","id":1,"method":"getEpochInfo","params":[{"commitment":"confirmed"}]}`
      : `{"jsonrpc":"2.0","id":1,"method":"getAccountInfo","params":["${a.account}",{"encoding":"base64","commitment":"confirmed"${slice ? `,"dataSlice":{"offset":${slice[0]},"length":${slice[1]}}` : ""}}]}`;
  const url = cliUrl(a.rpcUrl, a.cluster);
  return [
    { label: "curl", text: `curl -s ${a.rpcUrl} \\\n  -H 'Content-Type: application/json' \\\n  -d '${body}'` },
    {
      label: "Solana CLI",
      text: stake
        ? `solana validators --url ${url} --output json`
        : a.kind === "clock"
          ? `solana epoch-info --url ${url} --output json`
          : `solana account ${a.account} --url ${url} --output json`,
    },
    {
      label: "SDK",
      text: `import { recheck } from "@brot/sdk/read";\n// once the result is recorded:\nawait recheck("${a.campaign}", "${a.rpcUrl}");`,
    },
  ];
}
