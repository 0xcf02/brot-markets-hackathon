/**
 * Purpose: what the team's metrics share over the SQLite file (the admin panel): a lamport sum written in SQL and read
 *          back as a decimal string, exact (SQLite sums 64-bit integers and fails on overflow instead of rounding;
 *          bun:sqlite would hand a number back past 2^53, so the sum crosses as TEXT), and typed reads of one row or
 *          many. Reads only; the ingest is the one writer.
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import type { Store } from "../db/store";

/** `SUM(expr)` over lamport strings, as a decimal string; "0" over no row. */
export const lamportSum = (expr: string): string => `CAST(COALESCE(SUM(CAST(${expr} AS INTEGER)), 0) AS TEXT)`;

export type Params = Record<string, string | number>;

export const one = <T>(store: Store, sql: string, params: Params = {}): T => store.db.query(sql).get(params) as T;

export const many = <T>(store: Store, sql: string, params: Params = {}): T[] => store.db.query(sql).all(params) as T[];

export const DAY = 86_400;
