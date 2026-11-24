/**
 * Purpose: a kind 19 campaign's Cake as the read API serves it (`/api/v1/campaigns/:address/cake`, lane qs's route;
 *          `CakeRouteSchema`, @brot/sdk/schemas), fetched and checked, and turned into what a page may say of it under
 *          the three rules of the reviews [ORCH 2026-11-24]: nothing is shown as final until the route says `final`
 *          (every record final and a result stored); a voided Cake's recorded values are never presented as its result;
 *          `complete: false` shows as incomplete. Also its house-demonstration flag, which My wins reads.
 * Version: 0.1.0
 * Sprint:  47 (lane qw)
 */
import { CakeRouteSchema, type CakeRoute } from "@brot/sdk/schemas";

import { API_BASE } from "@/lib/api-client";

type Fetch = (url: string) => Promise<{ status: number; json: () => Promise<unknown> }>;

/** The Cake of the latest opening at `address`, or `null` when the API knows none (a 404). Throws on anything else. */
export async function fetchCakeRoute(
  address: string,
  fetcher: Fetch = fetch,
  base = API_BASE,
  /** The row's opening at a reused address (red team L5); the latest when left out. */
  opening?: number,
): Promise<CakeRoute | null> {
  const query = opening === undefined ? "" : `?opening=${opening}`;
  const response = await fetcher(`${base}/api/v1/campaigns/${encodeURIComponent(address)}/cake${query}`);
  if (response.status === 404) return null;
  if (response.status !== 200) throw new Error(`the read API answered ${response.status} for this campaign's Cake`);
  return CakeRouteSchema.parse(await response.json());
}

type Shown = { value: string; stale: boolean; exponentChanged: boolean } | null;

/** What a page may say of a Cake from the route. */
export type CakeRouteView = {
  /** `complete: false`: some of the Cake's events are not indexed yet; shown as incomplete. */
  incomplete: boolean;
  /** Every record final and a result stored: only then is anything shown as final. */
  final: boolean;
  /** The answer once final: the winning answers, or a void with its reason, whose values are not its result. */
  outcome: { kind: "pending" } | { kind: "answer"; winners: number[] } | { kind: "voided"; reason: string };
  /** Each subject's records as recorded: values only, never a result (a voided Cake's included). */
  records: { key: string; baseline: Shown; measure: Shown }[];
  demo: boolean;
};

const shown = (r: CakeRoute["subjects"][number]["baseline"]): Shown =>
  r === null ? null : { value: r.value, stale: r.stale, exponentChanged: r.exponent_changed };

export function cakeRouteView(route: CakeRoute): CakeRouteView {
  const recordsFinal = route.subjects.every((s) => [s.baseline, s.measure].every((r) => r === null || r.final));
  const final = route.result !== null && recordsFinal;
  const outcome: CakeRouteView["outcome"] = !final
    ? { kind: "pending" }
    : route.result!.state === "Void"
      ? { kind: "voided", reason: route.result!.void_reason ?? "unknown" }
      : { kind: "answer", winners: route.result!.winners };
  return {
    incomplete: !route.complete,
    final,
    outcome,
    records: route.subjects.map((s) => ({ key: s.key, baseline: shown(s.baseline), measure: shown(s.measure) })),
    demo: route.flags.house_demo,
  };
}
