/**
 * Purpose: the kit's layouts of the Fornada's events 31 to 36 (V5-PROGRAM-SPEC 1.0.9 sections 5.15 and 6.1; Sprint
 *          30), in the field order of programs/brot-markets/src/events/fornada.rs. ./events.ts adds them to `EVENTS`,
 *          so every LiteSVM test checks the SDK's decoding of them against these.
 * Version: 0.1.0
 * Sprint:  30 (the Fornada)
 */
import type { Layout } from "./layouts";

const HEAD: Layout = [
  ["fornada", "pubkey"],
  ["seq", "u64"],
];

export const EVENTS_FORNADA: Record<string, { discriminator: number; layout: Layout }> = {
  FornadaCreated: {
    discriminator: 31,
    layout: [
      ...HEAD,
      ["id", "u64"],
      ["series", "u64"],
      ["opener", "pubkey"],
      ["leg_count", "u8"],
      ["legs", { array: "u64", len: 5 }],
      ["ticket_close_at", "i64"],
      ["stake_min_usd", "u32"],
      ["stake_max_usd", "u32"],
      ["min_stake", "u64"],
      ["max_stake", "u64"],
      ["fee_bps", "u16"],
      ["house_share_bps", "u16"],
      ["price", "i64"],
      ["price_exponent", "i32"],
      ["price_publish_time", "i64"],
      ["rollover_cap", "u64"],
    ],
  },
  TicketBought: {
    discriminator: 32,
    layout: [
      ...HEAD,
      ["ticket", "pubkey"],
      ["baker", "pubkey"],
      ["index", "u32"],
      ["picks", { bytes: 5 }],
      ["combo", "u8"],
      ["stake", "u64"],
      ["stakes_total", "u64"],
      ["tickets", "u32"],
    ],
  },
  FornadaLegsRecorded: {
    discriminator: 33,
    layout: [...HEAD, ["legs_recorded", "u8"], ["legs_void", "u8"], ["legs_yes", "u8"]],
  },
  FornadaSettled: {
    discriminator: 34,
    layout: [
      ...HEAD,
      ["outcome", "u8"],
      ["legs_void", "u8"],
      ["legs_yes", "u8"],
      ["stakes_total", "u64"],
      ["rollover_in", "u64"],
      ["fee", "u64"],
      ["house_share", "u64"],
      ["payout_pool", "u64"],
      ["payout_base", "u64"],
      ["rollover_out", "u64"],
      ["rollover_cap", "u64"],
    ],
  },
  TicketSettled: {
    discriminator: 35,
    layout: [
      ...HEAD,
      ["ticket", "pubkey"],
      ["baker", "pubkey"],
      ["index", "u32"],
      ["stake", "u64"],
      ["eligible", "bool"],
      ["payout", "u64"],
      ["rent_returned", "u64"],
    ],
  },
  FornadaClosed: {
    discriminator: 36,
    layout: [
      ...HEAD,
      ["next_fornada", "pubkey"],
      ["rollover_sent", "u64"],
      ["dust_swept", "u64"],
      ["rent_returned", "u64"],
      ["by_admin", "bool"],
    ],
  },
};
