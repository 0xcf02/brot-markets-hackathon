/**
 * Purpose: the repository's files by a path found from THIS file, never from the working directory: the captured fixtures, the init
 *          files and the program binaries the harness reads resolve the same from any directory the run is started in
 *          (Sprint 58, lane qw; Sprint 56's red team F9). Before, `readFileSync("tests/fixtures/...")` failed anywhere but the repo root.
 * Version: 0.1.0
 * Sprint:  58 (lane qw)
 */
import { join, resolve } from "node:path";

/** The repository root: two folders above scripts/validator/. */
export const REPO_ROOT = resolve(import.meta.dir, "..", "..");

/** `parts` under the repository root, as an absolute path. */
export const repoPath = (...parts: string[]) => join(REPO_ROOT, ...parts);

/** A captured account's file (or the index) in tests/fixtures: `fixturePath("pyth-sol-usd-devnet.bin")`. */
export const fixturePath = (file: string) => repoPath("tests", "fixtures", file);
