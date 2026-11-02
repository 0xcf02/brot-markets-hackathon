/**
 * Purpose: /admin/brioche/api/<path>: the Brioche tab's calls to the board's service (GET, POST, PATCH and, from Q2,
 *          DELETE, with files going up and down), and its live stream, for a signed-in team wallet from the panel's own
 *          pages (features/admin/brioche/relay.ts). Never cached; the stream is dynamic by nature.
 * Version: 0.2.0
 * Sprint:  Brioche Q1, 2026-11-01; Q2, 2026-11-02
 */
import { relay } from "@/features/admin/brioche/relay";
import { RELAY_DEPS } from "@/features/admin/brioche/routes";

type Ctx = { params: Promise<{ path: string[] }> };

const handler = async (request: Request, ctx: Ctx) => relay(request, (await ctx.params).path, RELAY_DEPS);

export const GET = handler;
export const POST = handler;
export const PATCH = handler;
export const DELETE = handler;
