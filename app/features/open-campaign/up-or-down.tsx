/**
 * Purpose: "up or down" on a closing-price campaign in the creation box (catalogue V3): one click puts the feed's
 *          price now in the target field, so the campaign asks whether the price closes at or above (or at or below)
 *          where it is now. The program accepts it: nothing is read until the deadline.
 * Version: 0.1.0
 * Sprint:  catalogue V3
 */
"use client";

import { Button } from "@/components/ui/button";
import { SLOTS } from "./copy";

export function UpOrDown({ price, onPick }: { price: string; onPick: (target: string) => void }) {
  return (
    <Button variant="secondary" small onClick={() => onPick(price)}>
      {SLOTS.upOrDown(price)}
    </Button>
  );
}
