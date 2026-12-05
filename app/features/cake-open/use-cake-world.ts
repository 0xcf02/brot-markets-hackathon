/**
 * Purpose: what kind 19's creation box knows before "Review and sign" (QUESTION-FORMATS-SPEC 1.0.4 sections 4.1, 6.2
 *          and 6.3): the config the main box last read (../open-campaign/config-feed.ts), whether the box is open for
 *          this wallet, and only then the chain (the Clock and the EpochSchedule, ./poll.ts: at once and every 15
 *          seconds on the idle step, never while hidden, never once a question is prepared), the draft moved to a shape
 *          the config offers, the question it asks, the pools it names (read 400 ms after the last change) and
 *          `cake_create`'s and the opening's verdict on it (./reads.ts). Reads only.
 * Version: 0.2.0 (Sprint 48's fix round: nothing read while hidden or frozen, the config shared, the public bits; 0.1.0)
 * Sprint:  48 (lane qw)
 */
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { FetchedAccount } from "@brot/sdk/read";

import { rpc } from "@/lib/rpc";
import { sharedConfig, subscribeConfig } from "../open-campaign/config-feed";
import { cakeReader, cakeReading } from "./poll";
import { FIRST_DRAFT, questionOf, SHAPES, withShape, type CakeDraft } from "./question";
import { cakeBoxOpen, cakeRefusal, readCakeChain, readPools, shapesOpen, type CakeChain } from "./reads";

const POOL_DEBOUNCE_MS = 400;

export function useCakeWorld(wallet: string | null, frozen: boolean) {
  const config = useSyncExternalStore(subscribeConfig, sharedConfig, () => null);
  const [chain, setChain] = useState<CakeChain | null>(null);
  const [tick, setTick] = useState(0);
  const [draft, setDraft] = useState<CakeDraft>(FIRST_DRAFT);
  const [pools, setPools] = useState<{ key: string; accounts: (FetchedAccount | null)[] } | null>(null);
  const reader = useMemo(
    () =>
      cakeReader(() => {
        if (typeof document === "undefined" || document.visibilityState === "visible")
          readCakeChain(rpc).then(setChain, () => undefined);
      }),
    [],
  );
  const reading = cakeReading(config, wallet, frozen);
  useEffect(() => {
    reader.set(reading);
  }, [reader, reading, tick]);
  useEffect(() => () => reader.stop(), [reader]);

  const open = cakeBoxOpen(config, wallet);
  const world = open && chain ? { config, ...chain } : null;
  // Only the shapes the config offers this wallet; the draft follows the first of them.
  const offered = open
    ? shapesOpen(
        config,
        SHAPES.map((s) => s.shape),
        wallet,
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
  const refusal = question && world && poolsNow ? cakeRefusal(question, world, poolsNow, wallet) : null;
  /** Read the chain again now (after an opening landed). */
  const refresh = useCallback(() => {
    reader.stop();
    setTick((n) => n + 1);
  }, [reader]);
  return {
    open,
    world,
    offered,
    draft: current,
    setDraft,
    built,
    question,
    refusal,
    poolsRead: poolsNow !== null,
    refresh,
  };
}
