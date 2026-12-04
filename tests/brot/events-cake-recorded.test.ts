/**
 * Purpose: the test kit's event decoder takes both lengths of `CakeRecorded` (fix round, item 7; the SDK's decoder is lane qw's):
 *          447 bytes before Sprint 51, without `book_closes_at`, 455 until Sprint 55 and 495 since. Needs no binary.
 * Version: 0.1.0
 * Sprint:  51 (fix round)
 */
import { expect, test } from "bun:test";

import * as P from "./program";
import { decodeEvent } from "./sent-events";

const event = (length: number) => {
  const data = new Uint8Array(length);
  data[0] = P.IX.EMIT_EVENT;
  data[1] = 50;
  data.set([7], 100);
  return data;
};

test("CakeRecorded decodes at 495 bytes with its data hash, at 455 without it and at 447 without the book's close", () => {
  const now = decodeEvent(event(2 + 495));
  const mid = decodeEvent(event(2 + 455));
  const old = decodeEvent(event(2 + 447));
  expect(now?.name).toBe("CakeRecorded");
  expect(mid?.name).toBe("CakeRecorded");
  expect(old?.name).toBe("CakeRecorded");
  expect(now?.data.book_closes_at).toBe(0n);
  expect(now?.data.crossing_slot).toBe(0n);
  expect(mid?.data.book_closes_at).toBe(0n);
  expect(mid?.data.crossing_slot).toBe(undefined);
  expect(old?.data.book_closes_at).toBe(undefined);
  expect(old?.data.info_at).toBe(now?.data.info_at);
  expect(mid?.data.info_at).toBe(now?.data.info_at);
});
