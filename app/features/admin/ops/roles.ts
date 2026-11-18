/**
 * Purpose: who signs each on-chain act the team panel prepares, and who may not (Sprint 33; V5-PROGRAM-SPEC 1.0.5 §10,
 *          "each key one power"), as pure rules over the config the chain holds now, before anything is built: the
 *          credits (`credits_set`, `credits_close`) by the credits authority, or the admin, and **on mainnet only by the
 *          multisig** (§5.2, Ronaldo 2026-10-26: the panel names no credits authority there and prepares a Squads
 *          proposal); a voucher's load by the voucher authority (or the admin); a house campaign's opening and cancel by
 *          the house opener or a team key (a team key opens one only while another team key exists, §5.3); the admin's
 *          setters (`admin_set_switches`, `admin_set_roles`) by the admin, a Squads proposal on mainnet; a reclaim by
 *          anyone. A connected wallet that holds none of the act's powers is refused before any preparation, a team key
 *          above all for credits ("a team key cannot grant credits"). And the roles' own rule: the credits authority,
 *          the house opener and the voucher authority three different keys, none a team key nor the admin, the admin no
 *          team key (6252 `RoleOverlap`, the program's check, mirrored so a proposal the program would refuse is never
 *          prepared). The program decides in the end; these rules only keep the panel from preparing what it refuses.
 * Version: 0.1.1 (Sprint 44: the cluster by the SDK's one mapper, `clusterFromName`)
 * Sprint:  33 (the team panel for v5); 44
 */
import { clusterFromName, type GlobalConfig } from "@brot/sdk/read";

export type Act = "credits" | "voucherLoad" | "houseOpen" | "houseCancel" | "adminSetter" | "reclaim";
export type Cluster = "mainnet" | "devnet" | "local";
export const ZERO = "11111111111111111111111111111111";

/** How an act is signed: by a wallet in the browser, or as a proposal the multisig votes on. */
export type Signing = { by: "wallet"; signers: readonly string[] } | { by: "proposal"; authority: string };

const named = (a: string) => a !== ZERO;
const teamOf = (c: GlobalConfig) => c.team.slice(0, c.teamLen).map(String);

/**
 * The cluster the site runs on, by its `NEXT_PUBLIC_CLUSTER`, through the SDK's one mapper (`clusterFromName`, Sprint 44):
 * "mainnet" or "mainnet-beta" is mainnet, "devnet" or a missing name devnet, any other name throws.
 */
export const clusterOf = (raw: string | undefined): Cluster => clusterFromName(raw);

/** How `act` is signed on `cluster` under `config`. */
export function signingOf(act: Act, config: GlobalConfig, cluster: Cluster): Signing {
  const { roles } = config;
  const admin = String(config.admin);
  switch (act) {
    case "credits":
      if (cluster === "mainnet") return { by: "proposal", authority: admin };
      return { by: "wallet", signers: [String(roles.creditsAuthority), admin].filter(named) };
    case "voucherLoad":
      return { by: "wallet", signers: [String(roles.voucherAuthority), admin].filter(named) };
    case "houseOpen":
      return {
        by: "wallet",
        signers: [String(roles.houseOpener), ...(teamOf(config).length > 1 ? teamOf(config) : [])].filter(named),
      };
    case "houseCancel":
      return { by: "wallet", signers: [String(roles.houseOpener), ...teamOf(config)].filter(named) };
    case "adminSetter":
      return cluster === "mainnet" ? { by: "proposal", authority: admin } : { by: "wallet", signers: [admin] };
    case "reclaim":
      return { by: "wallet", signers: [] };
  }
}

/** Why `wallet` may not sign `act` in the browser, or null when it may (an empty signer list: anyone may). */
export function refusalOf(act: Act, wallet: string | null, config: GlobalConfig, cluster: Cluster): string | null {
  const signing = signingOf(act, config, cluster);
  if (signing.by === "proposal") return null; // nobody signs it here: the multisig votes on the proposal
  if (signing.signers.length === 0) return wallet === null ? "Connect a wallet to pay the network fee" : null;
  if (wallet === null) return "Connect the wallet that holds this power";
  if (signing.signers.includes(wallet)) return null;
  if (act === "credits" && teamOf(config).includes(wallet)) return "A team key cannot grant credits";
  if (act === "voucherLoad" && teamOf(config).includes(wallet)) return "A team key cannot load vouchers";
  if (act === "houseOpen" && teamOf(config).length === 1 && teamOf(config).includes(wallet))
    return "The only team key cannot open a house campaign: no other key could judge it";
  return "This wallet does not hold the power this act needs";
}

/** Why `roles` would be refused as the config's roles (`RoleOverlap`), or null; zero means "not named". */
export function roleOverlap(
  roles: { creditsAuthority: string; houseOpener: string; voucherAuthority: string },
  config: GlobalConfig,
): string | null {
  const list = [roles.creditsAuthority, roles.houseOpener, roles.voucherAuthority].filter(named);
  if (new Set(list).size !== list.length) return "Each role needs its own key";
  const team = teamOf(config);
  if (list.some((k) => team.includes(k))) return "A role key cannot be a team key";
  if (list.includes(String(config.admin))) return "A role key cannot be the admin";
  if (team.includes(String(config.admin))) return "The admin is a team key: the program refuses every role change";
  return null;
}
