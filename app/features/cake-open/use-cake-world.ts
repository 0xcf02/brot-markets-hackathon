/**
 * Purpose: what kind 19's creation box knows before "Review and sign" (QUESTION-FORMATS-SPEC 1.0.4 sections 4.1, 6.2
 *          and 6.3): the chain as the box reads it (once, then every 15 seconds while the tab is visible), the draft
 *          moved to a shape the config has switched on, the question it asks, the pools it names (read 400 ms after
 *          the last change), and `cake_create`'s verdict on it (./reads.ts). Reads only.
 * Version: 0.1.0
 * Sprint:  48 (lane qw)
 */
import { useCallback, useEffect, useState } from "react";
import type { FetchedAccount } from "@brot/sdk/read";

import { rpc } from "@/lib/rpc";
import { FIRST_DRAFT, questionOf, SHAPES, withShape, type CakeDraft } from "./question";
import { cakeRefusal, readCakeWorld, readPools, shapesOpen, type CakeWorld } from "./reads";

const REFRESH_MS = 15_000;
const POOL_DEBOUNCE_MS = 400;

export function useCakeWorld() {
  const [world, setWorld] = useState<CakeWorld | null>(null);
  const [tick, setTick] = useState(0);
  const [draft, setDraft] = useState<CakeDraft>(FIRST_DRAFT);
  const [pools, setPools] = useState<{ key: string; accounts: (FetchedAccount | null)[] } | null>(null);

  useEffect(() => {
    let live = true;
    const read = () =>
      readCakeWorld(rpc).then(
        (w) => live && setWorld(w),
        () => undefined,
      );
    read();
    const timer = setInterval(() => document.visibilityState === "visible" && read(), REFRESH_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [tick]);

  // Only the shapes whose format the config has switched on are offered; the draft follows the first of them.
  const offered = world
    ? shapesOpen(
        world.config,
        SHAPES.map((s) => s.shape),
      )
    : [];
  const current = offered.length === 0 || offered.includes(draft.shape) ? draft : withShape(draft, offered[0]!);
  const built = world ? questionOf(current, world.chain, world.pace) : null;
  const question = built && "question" in built ? built.question : null;
  const poolKey = question ? question.subjects.flatMap((s) => (s.pool ? [s.pool] : [])).join(",") : "";
  useEffect(() => {
    if (!question || poolKey === "") return;
    let live = true;
    const timer = setTimeout(
      () =>
        readPools(rpc, question).then(
          (accounts) => live && setPools({ key: poolKey, accounts }),
          () => undefined,
        ),
      POOL_DEBOUNCE_MS,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // The key carries every pool the question names.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [poolKey]);
  const poolsNow = poolKey === "" ? [] : pools?.key === poolKey ? pools.accounts : null;
  const refusal = question && world && poolsNow ? cakeRefusal(question, world, poolsNow) : null;
  /** Read the chain again now (after an opening landed). */
  const refresh = useCallback(() => setTick((n) => n + 1), []);
  return { world, offered, draft: current, setDraft, built, question, refusal, poolsRead: poolsNow !== null, refresh };
}
