/**
 * Purpose: the signed-bytes summary of the Fornada's five instructions (V5-PROGRAM-SPEC 1.0.9 section 5.15, Sprint 30,
 *          V1): the accounts each takes after its listed ones (the legs, the next Fornada of a rollover), checked in
 *          their shape, and each said in words from its bytes; a ticket names its picks, its stake (what leaves the
 *          baker's wallet) and the Fornada's vault it moves into.
 * Version: 0.1.2 (Sprint 47: the Cake's four and a kind 19 re-read's proofs routed to ./summary-cake.ts; 0.1.1, the
 *          review round: a creation's legs as pairs; the close's admin route)
 * Sprint:  30 (the Fornada); 47
 *
 * The other instructions go on to ./summary-usdc.ts (their extra accounts) and ./summary-other.ts (their words), so
 * ./summary-brot.ts calls this module for both. A leg is never trusted by its address alone: the program loads each
 * from its own bytes, and the summary names every one.
 */
import { AccountRole, type Address, type Instruction } from "@solana/kit";

import { BrotMarketsInstruction as B } from "../idl/generated/programs";
import type { Campaign } from "../read/accounts";
import { Side } from "../read/constants";
import { formatSol } from "../read/format";
import {
  describeLedgerPost,
  describeSetLedger,
  ledgerExtras,
  ledgerJoinTail,
  LEDGER_INSTRUCTIONS,
  ROLE_INSTRUCTIONS,
  rolesTailText,
} from "./summary-ledger";
import { cakeExtras, CAKE_INSTRUCTIONS, describeCake, rereadProofsText } from "./summary-cake";
import { describeOther, otherLamports } from "./summary-other";
import { POT_INSTRUCTIONS, potExtras, type PotCtx } from "./summary-pot";
import type { OpeningTerms } from "./summary-open";
import { describePot } from "./summary-pot-words";
import { extrasProblem } from "./summary-usdc";

type Meta = { address: Address; role: AccountRole };
type Slots = Record<string, { address: string }>;
type Ctx = {
  campaigns?: ReadonlyMap<string, Campaign>;
  contestsOpenedEarlier?: ReadonlySet<string>;
  linkRent?: bigint;
  cluster?: "devnet" | "mainnet";
  terms?: OpeningTerms;
} & PotCtx;

const all = (extra: readonly Meta[], role: AccountRole) => extra.every((m) => m.role === role);
/** Pairs of a writable campaign and its read-only metric account (a creation's legs). */
const legPairs = (extra: readonly Meta[]) =>
  extra.every((m, i) => m.role === (i % 2 === 0 ? AccountRole.WRITABLE : AccountRole.READONLY));
/** The admin's route at close: the next Fornada and its vault writable, the config read, the admin signing. */
const adminRoute = (extra: readonly Meta[]) =>
  all(extra.slice(0, 2), AccountRole.WRITABLE) &&
  extra[2]?.role === AccountRole.READONLY &&
  (extra[3]?.role === AccountRole.READONLY_SIGNER || extra[3]?.role === AccountRole.WRITABLE_SIGNER);

/** Why the accounts after a Fornada instruction's own are not the ones it takes; `undefined` for any other. */
function fornadaExtras(type: B, extra: readonly Meta[]): string | null | undefined {
  const n = extra.length;
  switch (type) {
    case B.FornadaCreate:
      return n >= 6 && n <= 10 && n % 2 === 0 && legPairs(extra)
        ? null
        : "a Fornada takes 3 to 5 legs after the listed accounts, each a writable campaign and its read-only metric account";
    case B.FornadaBuyTicket:
      return n >= 6 && n <= 10 && n % 2 === 0 && all(extra, AccountRole.READONLY)
        ? null
        : "a ticket takes each leg's campaign and metric account, read-only, after the listed accounts";
    case B.FornadaSettle:
      return n >= 1 && n <= 5 && all(extra, AccountRole.WRITABLE)
        ? null
        : "a settlement takes 1 to 5 writable legs after the listed accounts";
    case B.FornadaClose:
      return ((n === 0 || n === 2) && all(extra, AccountRole.WRITABLE)) || (n === 4 && adminRoute(extra))
        ? null
        : "a close takes nothing, or the next Fornada and its vault, writable, and on the admin's route the config and the admin signing, after the listed accounts";
    case B.FornadaSettleTicket:
      return n === 0 ? null : "it carries accounts the instruction does not take";
    default:
      return undefined;
  }
}

/**
 * The extra accounts' problem for any instruction: the Fornada's here, the Cake's and a kind 19 re-read's in
 * ./summary-cake.ts (Sprint 47), a pot's in ./summary-pot.ts (Sprint 49), the others' in ./summary-usdc.ts.
 */
export function extrasOf(
  type: B,
  d: Record<string, any>,
  a: Slots,
  extra: readonly Meta[],
  ctx: { campaigns?: ReadonlyMap<string, Campaign>; cluster?: "devnet" | "mainnet" } & PotCtx,
): string | null {
  const fornada = fornadaExtras(type, extra);
  if (fornada !== undefined) return fornada;
  // Sprint 55's fix round: an R3 campaign's join leads its tail with `LedgerRules`; what follows is checked as for any join.
  const joinTail = ledgerJoinTail(type, a, extra, ctx);
  if ("problem" in joinTail) return joinTail.problem;
  extra = joinTail.rest;
  const ledger = ledgerExtras(type, a, extra, ctx); // Sprint 55
  if (ledger !== undefined) return ledger;
  const pot = potExtras(type, d, a, extra, ctx); // Sprint 49
  if (pot !== undefined) return pot;
  const cake = cakeExtras(type, d, a, extra, ctx);
  return cake !== undefined ? cake : extrasProblem(type, d, a, extra, ctx);
}

const pickText = (pick: number) => (pick === Side.Yes ? "YES" : pick === Side.No ? "NO" : `byte ${pick}`);

/** The words of a Fornada instruction, and what it can take from a signer: a ticket's stake. */
function describeFornada(type: B, a: Slots, d: Record<string, any>, extra: readonly Meta[]) {
  const fornada = a.fornada.address;
  switch (type) {
    case B.FornadaCreate: {
      const legs = extra.filter((_, i) => i % 2 === 0).map((m) => m.address);
      const text = `Create Fornada #${d.id} of series ${d.series} at ${fornada} over ${legs.length} legs (${legs.join(", ")}): its tickets close at the legs' earliest entry close, its stake bounds are the config's US$ at the SOL/USD price, its rates and rollover cap the config's of today, fixed; ${a.opener.address} pays the rents of the Fornada and its vault ${a.fornadaVault.address}, returned when it closes`;
      return { text, lamports: 0n };
    }
    case B.FornadaBuyTicket: {
      const legs = extra.filter((_, i) => i % 2 === 0).map((m) => m.address);
      const picks = legs.map((leg, i) => `${pickText(d.picks[i])} on ${leg}`).join(", ");
      const text = `Buy ticket ${d.index} of Fornada ${fornada} for ${a.baker.address}: ${picks}; a stake of ${formatSol(d.stake)} SOL moves into the Fornada's vault ${a.fornadaVault.address}, back only through the Fornada's settlement; ${a.baker.address} pays the ticket's rent, returned when it is settled`;
      return { text, lamports: BigInt(d.stake) };
    }
    case B.FornadaSettle: {
      const legs = extra.map((m) => m.address).join(", ");
      const text = `Record the final results of ${extra.length} leg${extra.length === 1 ? "" : "s"} of Fornada ${fornada} (${legs}); once every leg is recorded, settle it: Brot's fee and the house share to Brot's fee vault ${a.feeVault.address}, the rest to the winners, or rolled over`;
      return { text, lamports: 0n };
    }
    case B.FornadaSettleTicket:
      return {
        text: `Pay ticket ${a.ticket.address} of Fornada ${fornada} from its vault to its baker ${a.baker.address}, with the ticket's rent`,
        lamports: 0n,
      };
    default: {
      const next = extra[0]?.address;
      const routed = extra.length === 4 ? `, routed by the admin ${extra[3].address} to another series` : "";
      const roll = next
        ? `its rollover into Fornada ${next} (a Fornada still selling tickets${routed || ", of its series"})`
        : "nothing rolled over";
      const text = `Close Fornada ${fornada}: ${roll}, its dust to Brot's fee vault ${a.feeVault.address}, the rents of the Fornada and its vault to ${a.rentPayer.address}`;
      return { text, lamports: 0n };
    }
  }
}

const FORNADA: readonly B[] = [
  B.FornadaCreate,
  B.FornadaBuyTicket,
  B.FornadaSettle,
  B.FornadaSettleTicket,
  B.FornadaClose,
];

/** The words of an instruction ./summary-brot.ts does not describe itself: the Fornada's here, the rest elsewhere. */
export function describeRest(
  type: B,
  a: Slots,
  d: Record<string, any>,
  ctx: Ctx,
  ix: Instruction,
  listed: number,
): { text: string; lamports: bigint; units?: bigint } {
  const extra = (ix.accounts ?? []).slice(listed);
  if (POT_INSTRUCTIONS.includes(type)) return describePot(type, a, d, extra, ctx);
  if (FORNADA.includes(type)) return describeFornada(type, a, d, extra);
  if (CAKE_INSTRUCTIONS.includes(type)) return describeCake(type, a, d, extra, ctx);
  if (LEDGER_INSTRUCTIONS.includes(type))
    return type === B.LedgerPost ? describeLedgerPost(a, d, ctx) : describeSetLedger(a, d);
  const proofs = type === B.RereadCampaign ? rereadProofsText(extra) : "";
  const rules = ROLE_INSTRUCTIONS.includes(type) ? rolesTailText(extra) : "";
  return { text: describeOther(type, a, d, ctx) + proofs + rules, lamports: otherLamports(type, ctx) };
}
