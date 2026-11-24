/**
 * Purpose: the keeper's kind 19 Cake duties assembled at start (Sprint 47, lane qs), so main.ts only wires them: Pyth's
 *          service from its settings (config-hermes.ts; none without a key), the rent of a new account read once per
 *          size, a new keypair per posted account, a random receiver treasury as Pyth's own clients pick one, the
 *          duties' memory, and the contest's proofs for a kind 19 stage-1 re-read (price-accounts.ts), posted through
 *          the landing the caller gives at that moment (its dry run and send gate).
 * Version: 0.1.0
 * Sprint:  47 (lane qs)
 */
import { generateKeyPairSigner, type Address, type TransactionSigner } from "@solana/kit";
import { decodeCake, fetchRaw, rentExemptMinimum, type SolanaRpc } from "@brot/sdk/read";

import type { Alerter } from "./alert";
import type { CakeDutyDeps } from "./cake-duty";
import { createCakeMemory } from "./cake-memory";
import type { PriceDeps } from "./cake-price";
import { loadHermesSettings, type HermesSettings } from "./config-hermes";
import type { LandingContext } from "./landing";
import { rereadProofs } from "./price-accounts";
import { hermesClient } from "./pyth-hermes";

export function cakeSetup(o: {
  rpc: SolanaRpc;
  payer: TransactionSigner;
  alerter: Alerter;
  log: CakeDutyDeps["log"];
  landingFor: () => LandingContext;
  settings?: HermesSettings;
}) {
  const settings = o.settings === undefined ? loadHermesSettings() : o.settings;
  const rents = new Map<number, bigint>();
  const price: Omit<PriceDeps, "landing"> | null = settings
    ? {
        hermes: hermesClient(settings),
        async rent(space) {
          if (!rents.has(space)) rents.set(space, await rentExemptMinimum(o.rpc, space));
          return rents.get(space)!;
        },
        newSigner: () => generateKeyPairSigner(),
        treasuryId: () => crypto.getRandomValues(new Uint8Array(1))[0]!,
      }
    : null;
  const duty: CakeDutyDeps = { memory: createCakeMemory(), alerter: o.alerter, price, log: o.log };
  const cakeProofs = async (cakeAt: Address) => {
    const raw = await fetchRaw(o.rpc, cakeAt);
    if (!raw) return null;
    const deps = price ? { ...price, landing: o.landingFor() } : null;
    return rereadProofs(deps, o.rpc, o.payer.address, decodeCake(raw));
  };
  return { duty, cakeProofs, hermesOrigin: settings ? new URL(settings.url).origin : null };
}
