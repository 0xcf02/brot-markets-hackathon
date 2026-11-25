/**
 * Purpose: replays one line of any Rust vector file of tests/vectors (seven since Sprint 30) through
 *          `@brot/sdk/read`'s math: splits it into kind, inputs and expected output, and hands the inputs to the
 *          kind's row (rows-math.js, rows-snapshot.js, rows-turbo.js, rows-usdc.js, rows-fornada.js, rows-pot.js,
 *          rows-books.js). No formula is copied here.
 * Version: 0.0.6 (Sprint 49: the pot's three raw-books kinds, chosen by the file; 0.0.5, Sprint 48: the pot's rows;
 *          0.0.4, Sprint 30's review round: the header; 0.0.3, the Fornada's rows; 0.0.2, Sprint 28: the Turbo's)
 * Sprint:  05 (SDK and the devnet cycle): the React Native check (proposal section 3.2); 28; 30; 48; 49
 *
 * A line is `kind,inputs,outputs`, split on its first two commas only: inputs are `;`-separated and
 * an output may hold a tuple with a comma, such as `(2403614236, 0)`.
 */
import { FORNADA_ROWS } from "./rows-fornada";
import { BOOKS_ROWS } from "./rows-books";
import { MATH_ROWS } from "./rows-math";
import { POT_ROWS } from "./rows-pot";
import { SNAPSHOT_ROWS } from "./rows-snapshot";
import { TURBO_ROWS } from "./rows-turbo";
import { USDC_ROWS } from "./rows-usdc";

const ROWS = { ...MATH_ROWS, ...SNAPSHOT_ROWS, ...TURBO_ROWS, ...USDC_ROWS, ...FORNADA_ROWS, ...POT_ROWS };
// Sprint 49: pot-vectors.csv's `snapshot` rows are `pot_snapshot` on raw sums, not today's two-sided snapshot (which
// snapshot-vectors.csv holds under the same kind name), so its rows are chosen by the file.
const POT_FILE_ROWS = { ...ROWS, ...BOOKS_ROWS };

/** The kinds this runner replays, in the order the row files list them. */
export const KINDS = Object.keys(POT_FILE_ROWS);

/** One line of `file`: its kind, the SDK's output and the Rust output. `null` for the header or a blank line. */
export function replay(line, file = "") {
  const first = line.indexOf(",");
  const second = line.indexOf(",", first + 1);
  if (first < 0 || second < 0) return null;
  const kind = line.slice(0, first);
  if (kind === "kind") return null;
  const row = (file.includes("pot-vectors") ? POT_FILE_ROWS : ROWS)[kind];
  const expected = line.slice(second + 1);
  if (!row) return { kind, actual: `no replay for kind ${kind}`, expected };
  return { kind, actual: row(line.slice(first + 1, second).split(";")), expected };
}
