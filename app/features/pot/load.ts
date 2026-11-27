/**
 * Purpose: what a pot's page reads, through the SDK over RPC (Sprint 50): the config first (nothing else is read before
 *          it, and nothing at all while no pot format is on: ./gate.ts), then the pot, its Cake, the chain's clock (A-7) and
 *          the connected wallet's own entry on each answer, and, for a Clock question, the network's pace (the lock's time). A
 *          pot of a format that is off, or of sources a public wallet may not open (the public view: ./gate.ts), is `hidden`,
 *          as the page would never have been linked; an address that holds no pot is `missing`.
 * Version: 0.2.0 (Sprint 50's fix round: the public view, the pace of a Clock question; 0.1.0)
 * Sprint:  50 (lane qw)
 */
import { address } from "@solana/kit";
import {
  configAddress,
  decodeGlobalConfig,
  decodePot,
  decodePotEntry,
  fetchRaw,
  fetchRawMany,
  isRefusal,
  potEntryAddress,
  readChainTime,
  usedSubjects,
  viewCake,
  type Cake,
  SubjectSource,
  type ChainTime,
  type EpochPace,
  type GlobalConfig,
  type Pot,
  type PotEntry,
  type SolanaRpc,
} from "@brot/sdk/read";
import { readPace } from "@brot/sdk/tx";

import { potVisible } from "./gate";

export type PotData = {
  address: string;
  pot: Pot;
  cake: Cake;
  chain: ChainTime;
  /** The network's pace, read for a Clock question only (the time its joins lock at); `null` otherwise or when unread. */
  pace: EpochPace | null;
  /** The connected wallet's entries, one per answer it is on. */
  mine: PotEntry[];
};

export type PotRead = { kind: "hidden" } | { kind: "missing" } | { kind: "ready"; data: PotData };

/** The program's config, or `null` when it cannot be read: the only read a hidden surface may make. */
export async function loadConfig(rpc: SolanaRpc): Promise<GlobalConfig | null> {
  const raw = await fetchRaw(rpc, await configAddress());
  if (!raw) return null;
  try {
    return decodeGlobalConfig(raw);
  } catch (error) {
    if (isRefusal(error)) return null;
    throw error;
  }
}

/** The pot at `at`, its Cake and the wallet's entries; call it only once the config says a pot format is on. */
export async function loadPot(
  rpc: SolanaRpc,
  config: GlobalConfig,
  at: string,
  wallet: string | null,
): Promise<PotRead> {
  const raw = await fetchRaw(rpc, address(at));
  if (!raw || raw.data.length === 0) return { kind: "missing" };
  let pot: Pot;
  try {
    pot = decodePot(raw);
  } catch (error) {
    if (isRefusal(error)) return { kind: "missing" };
    throw error;
  }
  const [cakeRaw, chain] = await Promise.all([fetchRaw(rpc, address(pot.cake)), readChainTime(rpc)]);
  if (!cakeRaw) return { kind: "missing" };
  const cake = viewCake(cakeRaw);
  const sources = usedSubjects(cake).map((s) => s.source);
  if (!potVisible(config, { format: cake.format, sources }, wallet)) return { kind: "hidden" };
  const pace = sources.includes(SubjectSource.Clock) ? await readPace(rpc).catch(() => null) : null;
  const entries =
    wallet === null
      ? []
      : await fetchRawMany(
          rpc,
          await Promise.all(
            // A typed guess has no answers and one entry per wallet, on answer 0 (Sprint 52, differential H2).
            Array.from({ length: Math.max(1, pot.answerCount) }, (_, i) =>
              potEntryAddress(address(at), address(wallet), i),
            ),
          ),
        );
  const mine = entries.flatMap((entry) => (entry && entry.data.length > 0 ? [decodePotEntry(entry)] : []));
  return { kind: "ready", data: { address: at, pot, cake, chain, pace, mine } };
}
