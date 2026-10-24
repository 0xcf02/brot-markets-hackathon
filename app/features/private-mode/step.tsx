/**
 * Purpose: the anonymous mode's two layout pieces, shared by its steps: a step's card with its heading, and a line
 *          of body text.
 * Version: 0.1.0
 * Sprint:  Privacy Week (Superteam Brasil), outside the roadmap
 */
import type { ReactNode } from "react";

import { Card } from "@/components/ui/card";

export const Step = ({ title, children }: { title: string; children: ReactNode }) => (
  <Card as="section" className="space-y-3 p-4">
    <h2 className="panel-head">{title}</h2>
    {children}
  </Card>
);

export const Text = ({ children }: { children: ReactNode }) => <p className="m-0 text-sm">{children}</p>;
