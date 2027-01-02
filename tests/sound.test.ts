import { expect, test } from "bun:test";
import { nextBar, openPack } from "../src/render/samples";

test("a strict piece is left only at the end of a bar", () => {
  expect(nextBar("fight", 10, 11)).toBeCloseTo(12.4);
  expect(nextBar("fight", 10, 12.4)).toBeCloseTo(12.4);
  expect(nextBar("fight", 10, 12.41)).toBeCloseTo(14.8);
  expect(nextBar("fight", 10, 11, 0.8)).toBeCloseTo(11.6);
});

test("a free piece, or silence, can be left at once", () => {
  expect(nextBar("approach", 10, 11)).toBe(11);
  expect(nextBar(null, 0, 3)).toBe(3);
});

test("a pack gives back its list and its sounds, wherever it starts in memory", () => {
  const head = new TextEncoder().encode(JSON.stringify({ "roar-1": [0, 2], horn: [2, 1] }));
  const data = new Uint8Array(3 + 4 + head.length + 3);
  new DataView(data.buffer).setUint32(3, head.length, true);
  data.set(head, 7);
  data.set([7, 8, 9], 7 + head.length);
  const { index, bytes } = openPack(data.subarray(3));
  expect(index).toEqual({ "roar-1": [0, 2], horn: [2, 1] });
  expect([...bytes]).toEqual([7, 8, 9]);
});
