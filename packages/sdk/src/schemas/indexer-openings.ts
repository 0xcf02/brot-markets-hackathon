/**
 * Purpose: the indexer's openings route as a zod schema (Sprint 31, carried from Sprint 23's review): each opening of
 *          a campaign address with what only the indexer knows of it, the team's label decided against the team in use
 *          at its `CampaignOpened` (`creator_is_team`), so the read API labels a campaign without the config's current
 *          team and a later team change never relabels an earlier campaign. Identified as the chain does: the
 *          address, the opening, the id and the opening time, which the read API matches against the live account.
 *          `GET /api/v1/openings?closed=&limit=&offset=` on the indexer's loopback port; the read API reads it and does
 *          not forward it. The conventions are indexer.ts's.
 * Version: 0.0.1
 * Sprint:  31 (indexer v3 and the API DTOs)
 */
import { z } from "zod";

import { CakeNamesSchema } from "./indexer-cake";

const Count = z.string().regex(/^\d+$/, "a whole number as a decimal string");
const Address = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, "a base58 address");

export const OpeningLabelSchema = z.object({
  campaign: Address,
  opening: z.number().int().min(1),
  id: Count,
  opens_at: Count,
  creator: Address,
  /** Opened by the team: a house opening, or a creator on the team at its `CampaignOpened`. */
  creator_is_team: z.boolean(),
  origin: z.string(),
  closed: z.boolean(),
  /**
   * Sprint 49 (lane qs): what names a kind 19 opening's answers (./indexer-cake.ts `CakeNamesSchema`); null on every
   * other kind and when the indexer cannot tell. Absent from an indexer older than Sprint 49.
   */
  cake: CakeNamesSchema.nullable().optional(),
});

export const OpeningsSchema = z.object({
  as_of_slot: Count,
  chain_time: Count.nullable(),
  total: z.number().int().min(0),
  offset: z.number().int().min(0),
  limit: z.number().int().min(1).max(1_000),
  items: z.array(OpeningLabelSchema),
});

export type OpeningLabel = z.infer<typeof OpeningLabelSchema>;
export type Openings = z.infer<typeof OpeningsSchema>;
