/**
 * Purpose: the keyed API's join preparation (Sprint 38; A-3): the caller sends a public wallet address and the join's
 *          terms, and gets back the SDK's `prepareJoin` (packages/sdk tx) for that wallet as a no-op signer: the
 *          unsigned transaction (base64 wire bytes, every signature slot empty) with its blockhash lifetime, the
 *          deterministic summary of exactly those bytes, the checks and the simulation, and the whole debit. The API
 *          never signs, never holds a key and has none to hold: the terms are a strict object of exactly
 *          `wallet`, `campaign`, `side`, `amount` and optionally `turbo`, `slippage_bps` and `expected_entry_total`
 *          (A-9's retry guard), each of its shape, any other field refused without echoing its name or value (so no
 *          private key or secret is accepted in a field of its own), the body at most 2 KB. A 32-byte seed has an
 *          address's shape and cannot be told apart: the reference warns never to paste one. The preparation reads the
 *          chain through the API's own RPC setting (API_RPC_URL), nothing else, each call aborted at the time bound,
 *          against the snapshot's program deploy when known (A-8). A refusal is an answer, `ok: false` with its stage
 *          (`check`, `funds` or `simulation`), as the SDK names it.
 * Version: 0.2.1 (round 3, 2026-11-23: the calls counted; 0.2.0, the fix round: no field name echoed, the abortable
 *          RPC, the deploy slot)
 * Sprint:  38 (the open API with keys, built switched off); RPC round 3
 */
import { prepareJoin, type PreparedJoin } from "@brot/sdk/tx";
import { Side, withCallCount, type Cluster, type RpcCalls, type SolanaRpc } from "@brot/sdk/read";
import {
  address,
  createDefaultRpcTransport,
  createNoopSigner,
  createSolanaRpcFromTransport,
  getBase64EncodedWireTransaction,
  isAddress,
  type Address,
} from "@solana/kit";

export const MAX_TERMS_BYTES = 2_048;
const U64_MAX = 18_446_744_073_709_551_615n;
const FIELDS = new Set(["wallet", "campaign", "side", "amount", "turbo", "slippage_bps", "expected_entry_total"]);
const WHOLE = /^(0|[1-9][0-9]{0,19})$/;

export type JoinTerms = {
  wallet: Address;
  campaign: Address;
  side: "yes" | "no";
  amount: bigint;
  turbo: boolean;
  slippageBps: number | undefined;
  expectedEntryTotal: bigint | undefined;
};

/** Terms that are not a join's: the message names the field, never its value. */
export class BadTerms extends Error {}

const u64 = (value: unknown, name: string, min: bigint): bigint => {
  if (typeof value !== "string" || !WHOLE.test(value)) throw new BadTerms(`${name} must be a whole number as a string`);
  const n = BigInt(value);
  if (n < min || n > U64_MAX) throw new BadTerms(`${name} is out of range`);
  return n;
};
const addressOf = (value: unknown, name: string): Address => {
  if (typeof value !== "string" || !isAddress(value)) throw new BadTerms(`${name} must be a public address (base58)`);
  return address(value);
};

/** The terms a body carries, checked whole; throws BadTerms otherwise. */
export function parseJoinTerms(text: string): JoinTerms {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new BadTerms("the body is not JSON");
  }
  if (raw === null || typeof raw !== "object" || Array.isArray(raw))
    throw new BadTerms("the body is not a JSON object");
  const body = raw as Record<string, unknown>;
  // An unknown field is refused without its name (the fix round): a name can carry what it was meant to hold.
  if (Object.keys(body).some((k) => !FIELDS.has(k)))
    throw new BadTerms(`an unknown field: only ${[...FIELDS].join(", ")} are taken`);
  if (body.side !== "yes" && body.side !== "no") throw new BadTerms("side must be yes or no");
  if (body.turbo !== undefined && typeof body.turbo !== "boolean") throw new BadTerms("turbo must be true or false");
  const bps = body.slippage_bps;
  if (bps !== undefined && (typeof bps !== "number" || !Number.isInteger(bps) || bps < 0 || bps > 2_000))
    throw new BadTerms("slippage_bps must be a whole number from 0 to 2000");
  return {
    wallet: addressOf(body.wallet, "wallet"),
    campaign: addressOf(body.campaign, "campaign"),
    side: body.side,
    amount: u64(body.amount, "amount", 1n),
    turbo: body.turbo === true,
    slippageBps: bps as number | undefined,
    expectedEntryTotal:
      body.expected_entry_total === undefined ? undefined : u64(body.expected_entry_total, "expected_entry_total", 0n),
  };
}

/**
 * A preparation: `signal` aborts its RPC calls at the time bound; `deploySlot` is the snapshot's program deploy (A-8),
 * when known, so a preparation against a program upgraded since then stops (`ProgramUpgraded`).
 */
export type Prepare = (terms: JoinTerms, o: { signal: AbortSignal; deploySlot?: bigint }) => Promise<PreparedJoin>;

/**
 * Kit's RPC on `rpcUrl` whose every call also ends with `signal` (the fix round: the time bound aborts them); with
 * `calls`, each method is counted there (round 3, the API's `rpc-minute` line).
 */
export function abortableRpc(rpcUrl: string, signal: AbortSignal, calls?: RpcCalls): SolanaRpc {
  const plain = createDefaultRpcTransport({ url: rpcUrl });
  const base = calls ? (withCallCount(plain, calls) as typeof plain) : plain;
  const transport = ((config: Parameters<typeof base>[0]) =>
    base({ ...config, signal: config.signal ? AbortSignal.any([config.signal, signal]) : signal })) as typeof base;
  return createSolanaRpcFromTransport(transport) as unknown as SolanaRpc;
}

/** The SDK's preparation through the API's own RPC (API_RPC_URL), the wallet a no-op signer: nothing here can sign. */
export const sdkPrepare =
  (rpcUrl: string, calls?: RpcCalls, cluster?: Cluster): Prepare =>
  (t, o) =>
    prepareJoin({
      ...{ rpc: abortableRpc(rpcUrl, o.signal, calls), baker: createNoopSigner(t.wallet), campaign: t.campaign },
      ...{ side: t.side === "yes" ? Side.Yes : Side.No, amount: t.amount, turbo: t.turbo },
      ...{ slippageBps: t.slippageBps, expectedEntryTotal: t.expectedEntryTotal },
      ...(o.deploySlot === undefined ? {} : { deploySlot: o.deploySlot }),
      // D-3: an R3 campaign's join is prepared only when told the cluster (the API's own build, `config.build`).
      ...(cluster === undefined ? {} : { cluster }),
    });

const summaryOf = (s: Extract<PreparedJoin, { summary: unknown }>["summary"]) => ({
  ...{ trusted: s.trusted, lines: s.lines, fee_payer: s.feePayer, signatures: s.signatures },
  ...{ network_fee_at_most: s.networkFeeAtMost, lamports_at_most: s.lamportsAtMost, units_at_most: s.unitsAtMost },
  priority_fee_at_most: s.priorityFeeAtMost,
});
const simulationOf = (s: Extract<PreparedJoin, { simulation: unknown }>["simulation"]) => ({
  ...{ ok: s.ok, error_code: s.errorCode, error_name: s.errorName, error_message: s.errorMessage },
  ...{ units_consumed: s.unitsConsumed, logs: s.logs.slice(0, 100) },
});

/** A preparation as JSON: fixed fields only, amounts as strings. */
export function preparedBody(p: PreparedJoin): Record<string, unknown> {
  if (p.stage === "check") {
    const r = p.check.refusal;
    return { ok: false, stage: "check", refusal: { code: r.code, name: r.errorName, message: r.message } };
  }
  if (p.stage === "funds") return { ok: false, stage: "funds", funds: p.funds };
  if (p.stage === "simulation")
    return { ok: false, stage: "simulation", simulation: simulationOf(p.simulation), summary: summaryOf(p.summary) };
  const lifetime = (
    p.message as unknown as { lifetimeConstraint?: { blockhash?: string; lastValidBlockHeight?: bigint } }
  ).lifetimeConstraint;
  const d = p.debit;
  return {
    ...{ ok: true, stage: "ready", transaction: getBase64EncodedWireTransaction(p.transaction), encoding: "base64" },
    lifetime: {
      blockhash: lifetime?.blockhash ?? null,
      last_valid_block_height: lifetime?.lastValidBlockHeight ?? null,
    },
    ...{ expected_entry_total: p.expectedEntryTotal, min_return_bps: p.minReturnBps },
    check: {
      estimate_bps: p.check.estimateBps,
      is_first: p.check.isFirst,
      join_index: p.check.joinIndex,
      turbo: p.check.turbo,
    },
    summary: summaryOf(p.summary),
    simulation: simulationOf(p.simulation),
    debit: {
      ...{ amount: d.amount, turbo: d.turbo, rents: d.rents, network_fee: d.networkFee, total: d.total },
      ...(d.usdc ? { usdc: d.usdc } : {}),
    },
  };
}
