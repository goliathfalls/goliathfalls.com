import { expect, test } from "bun:test";
import { Hushbill } from "../src/sim/hushbill";
import { LANDS } from "../src/sim/round";
import { forThumbs, INTROS, pressTo, sayFor, TALK } from "../src/words";

test("every land has an introduction, and none says what taking or sparing a heart brings", () => {
  expect(INTROS).toHaveLength(LANDS.length);
  for (const intro of INTROS) expect(intro).not.toMatch(/\b(spare|take the heart|ally)\b/i);
});

test("a phone is never told to use a mouse", () => {
  expect(forThumbs("Hold left mouse, right mouse, Space, Shift. W to move")).toBe(
    "Hold Strike, Hook, Leap, Hold on. Push the left side to move",
  );
});

test("a hint reads well on a button that is called Hold on", () => {
  expect(forThumbs("Stand in the light and hold Shift")).toBe(
    "Stand in the light and keep a thumb on Hold on",
  );
  expect(forThumbs("Move the mouse to look around")).toBe("Drag the right side to look around");
});

test("a controller hears the names of its own buttons, and the gold button too", () => {
  const all = "Left mouse, right mouse, Space, Shift";
  expect(sayFor("pad", all, "Xbox Wireless Controller (STANDARD GAMEPAD)")).toBe("X, RT, A, LT");
  expect(sayFor("pad", all, "DualSense Wireless Controller")).toBe("Square, R2, Cross, L2");
  expect(sayFor("pad", "W to move")).toBe("Left stick to move");
  expect(sayFor("keys", all)).toBe(all);
  expect((["keys", "thumbs", "pad"] as const).map((hands) => pressTo(hands, "hunt"))).toEqual([
    "Click to hunt",
    "Tap to hunt",
    "Press A to hunt",
  ]);
});

test("before Breakpalm nobody is taught to haul or wait", () => {
  expect(INTROS[0]).not.toMatch(/haul|wait|to tear|bait/i);
});

test("Hushbill breathes as Nera counts it: whistle, gulps, hush, stab and steps in fifteen seconds", () => {
  const says = TALK.find((t) => t.who === "Nera Sluice")!.says;
  expect(says).toContain("fifteen beats");
  const g = new Hushbill();
  const parts: string[] = [];
  const whistles: number[] = [];
  let gulps = 0;
  let steps = 0;
  for (let i = 0; i < 60 * 60 && whistles.length < 2; i++) {
    const was = g.breath;
    g.step(1 / 60);
    if (whistles.length === 1)
      for (const e of g.events) {
        if (e.type === "breath" && e.part === "gulp") gulps++;
        if (e.type === "impact" && e.kind === "step") steps++;
      }
    if (g.breath === was) continue;
    if (g.breath === "whistle") whistles.push(i / 60);
    if (whistles.length === 1) parts.push(g.breath);
  }
  expect(parts).toEqual(["whistle", "in", "hush", "stab", "out"]);
  expect([gulps, steps]).toEqual([3, 3]);
  expect(Math.round(whistles[1] - whistles[0])).toBe(15);
});
