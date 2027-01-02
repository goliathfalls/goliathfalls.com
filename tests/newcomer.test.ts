import { expect, test } from "bun:test";
import { Vector3 } from "three";
import { guardLesson, huntGuide, type Lessons, openingGuide, wayOf } from "../src/guide";
import { Bare } from "../src/replay";
import { type Input, idle } from "../src/sim/fighter";
import type { Giant, Plate } from "../src/sim/giant";
import { newTown, refusal } from "../src/sim/town";
import { T } from "../src/sim/tuning";
import { eye } from "../src/sim/world";
import { nextStep } from "../src/town/goods";

/** When the lens has come down behind the hunter, for whoever waits for it. */
const CONTROL = 5.7;

/** How somebody who has never seen the game goes about it. They only know what the hint says. */
interface Newcomer {
  name: string;
  /** Seconds between a hint and doing it. */
  late: number;
  /** Seconds the hook button stays down. */
  press: number;
  /** Runs on without a look at the small ones, until a hint sends them elsewhere. */
  runs?: boolean;
  /** Radians away from the giant when they take over. */
  away?: number;
}
const NEWCOMERS: Newcomer[] = [
  { name: "reads and taps", late: 0.5, press: 0.12 },
  { name: "is slow", late: 1.2, press: 0.25 },
  // Neither a tap nor long enough for the second key.
  { name: "lets go too late for a tap", late: 1, press: 0.6 },
  { name: "holds the hook", late: 0.5, press: 4 },
  { name: "runs past the small ones", late: 0.5, press: 0.12, runs: true },
  { name: "runs past and holds", late: 0.7, press: 4, runs: true },
  { name: "looks back first", late: 0.6, press: 0.15, away: Math.PI },
  { name: "looks to the side and holds", late: 0.8, press: 3, away: 1.7 },
];
/** Nobody knows more than these words say. Another line on the screen is a mistake in the test or the game. */
const KNOWN = [
  "",
  "W to move",
  "Left mouse to hit",
  "Hold left mouse",
  "Let go!",
  "Move the mouse to look around",
  "Run to the light",
  "Aim at the light",
  "Tap right mouse to fly in",
  "Left mouse to fly in",
  "Hold right mouse, then left mouse to fly in",
  "Left mouse to cut",
  "Look at a plate",
  "Let go to fly",
  "Space to get off",
  // Without the opening.
  "Left mouse to fly in and cut",
  "Left mouse to cut as you arrive",
  "Run with the company. W to move",
  "Aim at a green plate",
  "It is behind you. Turn around",
  "Three quick taps of left mouse",
  "Another hunter takes your place",
  "Look at a plate, then tap right mouse",
  "It missed! Left mouse to strike back",
  "Seam open! Hold left mouse, then let go",
  "Cracked. Hold left mouse, then let go",
  "It stomps with this leg. Space to get off",
  "Its hand comes. Wait for the white ring",
  "Now! Space to get off",
];

function play(seed: number, who: Newcomer, hasOpening: boolean) {
  const hunt = new Bare({
    commit: "dev",
    map: 0,
    seed,
    size: T.company.size,
    friends: [],
    isFirst: true,
  });
  const { world, me } = hunt;
  if (hasOpening) world.playOpening();
  else world.startAtCamp();
  const giant = world.giant as Giant;
  const begins = hasOpening ? CONTROL : 0;
  const look = new Vector3(0, 0, -1).applyAxisAngle(UP, who.away ?? 0);
  const seen: { time: number; hint: string }[] = [];
  const at = { hook: -1, fly: -1, cut: -1, off: -1 };
  const done: Lessons = {};
  const learn = (what: keyof Lessons) => {
    done[what] = (done[what] ?? 0) + 1;
  };
  let was = me.state;
  const to = new Vector3();
  let pressed = -9;
  let [hasSlipped, wasTethered] = [false, false];
  let hint = "";
  let since = 0;
  while (
    world.time < begins + 60 &&
    Math.min(at.fly, at.cut, at.off) < 0 &&
    !world.opening?.isOver
  ) {
    const { opening } = world;
    const input: Input = idle();
    const from = eye(me, new Vector3());
    if (world.time >= begins) {
      // Without the opening: the plate that the arrow points at.
      const [goal] = giant.plates
        .filter((p) => p.kind === "leg" && !p.broken)
        .sort(
          (p, q) => q.tear - p.tear || p.box.pos.distanceTo(me.pos) - q.box.pos.distanceTo(me.pos),
        );
      const light = opening ? wayOf(opening, me) : goal.middle(new Vector3());
      const aimed = world.aimAt(from, look, me.rig.range)?.plate;
      const near = world.plateNear(me, look);
      const isLost = !!light && look.angleTo(to.copy(light).sub(from)) > 0.6;
      const isBehind = to.copy(giant.body).sub(me.pos).setY(0).angleTo(look) > 1.3;
      seen.push({
        time: world.time,
        hint: opening
          ? openingGuide(opening, me, near, aimed, isLost, hasSlipped)
          : huntGuide(giant, me, near, done, { aimed, isBehind, isLost, hasSlipped }),
      });
      let now = hint;
      while (seen.length && seen[0].time <= world.time - who.late) now = seen.shift()!.hint;
      // Who cut and got off is past the first steps, and the fight has words of its own.
      if (at.off < 0) expect(KNOWN).toContain(now);
      if (now !== hint) {
        since = world.time;
        if (process.env.TELL === "all")
          console.info(
            (world.time - begins).toFixed(1),
            opening?.phase,
            me.state,
            `z ${me.pos.z.toFixed(0)}`,
            now || "-",
          );
      }
      hint = now;
      /** Hands turn the view this far in one step. */
      const turn = (p: Vector3) => {
        to.copy(p).sub(from).normalize();
        const angle = look.angleTo(to);
        if (angle < 1e-4) return;
        const k = Math.min(1, (1.6 * T.step) / angle);
        if (angle > 3) look.applyAxisAngle(UP, 1.6 * T.step);
        else look.lerp(to, k).normalize();
      };
      const isOn = (every: number) => (world.time - since) % every < 0.1;
      const runt = opening?.runts.standing.sort(
        (p, q) => p.pos.distanceTo(me.pos) - q.pos.distanceTo(me.pos),
      )[0];
      if (/W to move$/.test(hint)) input.y = 1;
      if (hint.startsWith("It is behind")) turn(giant.body);
      if (/to hit|^Hold left/.test(hint)) {
        if (who.runs) input.y = 1;
        else {
          if (runt) turn(to.copy(runt.pos).setY(1).clone());
          input.strike = hint.startsWith("Hold") || isOn(0.4);
        }
      }
      if (hint === "" && me.state === "ground") input.y = 1;
      if (/the light$|look around/.test(hint) && light) turn(light);
      if (hint === "Run to the light") input.y = 1;
      if (/^(Look at a|Aim at a green) plate/.test(hint)) {
        const [p] = world.giant.plates
          .filter((q) => !q.broken)
          .sort((p, q) => p.box.pos.distanceTo(from) - q.box.pos.distanceTo(from));
        turn(p.box.pos);
      }
      if (/ap right/.test(hint) && world.time > pressed + who.press + 0.8) pressed = world.time;
      const isHeld = hasSlipped && /^Hold right|^Left mouse to fly in/.test(hint);
      input.hook = isHeld || (world.time < pressed + who.press && hint !== "Let go to fly");
      if (/^Left mouse to (fly in|cut)|quick taps|strike back$/.test(hint))
        input.strike = isOn(0.35);
      if (hint.endsWith("Space to get off")) input.dodge = isOn(0.6);
    }
    input.look.copy(look);
    world.send(me.id, input);
    hunt.advance();
    hasSlipped ||= wasTethered && me.state === "ground";
    wasTethered = me.state === "tether";
    // With a short tap the flight begins in the step in which the hook bites.
    const isFlying = me.state === "zip" || me.state === "swing";
    if (at.hook < 0 && (isFlying || (me.hook && me.hook.flight <= 0)))
      at.hook = world.time - begins;
    if (at.fly < 0 && isFlying) {
      learn("fly");
      at.fly = world.time - begins;
    }
    for (const e of world.events)
      if (e.type === "blow" && e.who === me.id && e.on === "armour") {
        learn(e.move);
        if (at.cut < 0) at.cut = world.time - begins;
      }
    if (me.state === "climb" && was !== "climb") learn("stick");
    if (was === "climb" && me.state === "air" && me.sinceHurt > 0.5) {
      learn("off");
      if (at.cut > 0 && at.off < 0) at.off = world.time - begins;
    }
    was = me.state;
  }
  return at;
}
const UP = new Vector3(0, 1, 0);

for (const hasOpening of [true, false])
  for (const who of NEWCOMERS)
    test(`${hasOpening ? "after" : "without"} the opening, a newcomer who ${who.name} hooks, flies, cuts a plate and gets off within a minute`, () => {
      const failed: string[] = [];
      for (let seed = 1; seed <= 12; seed++) {
        const { hook, fly, cut, off } = play(seed, who, hasOpening);
        const told = `seed ${seed}: hook ${hook.toFixed(1)}, fly ${fly.toFixed(1)}, cut ${cut.toFixed(1)}, off ${off.toFixed(1)}`;
        if (process.env.TELL) console.info(hasOpening, who.name, told);
        if (Math.min(hook, fly, cut, off) < 0 || cut > 60) failed.push(told);
      }
      expect(failed).toEqual([]);
    });

test("without the opening the first hints say where to look and how to get off, and only to newcomers", () => {
  const { world, me } = new Bare({
    commit: "dev",
    map: 0,
    seed: 1,
    size: T.company.size,
    friends: [],
    isFirst: true,
  });
  world.startAtCamp();
  const giant = world.giant as Giant;
  const sight = { aimed: null, isBehind: false, isLost: false, hasSlipped: false };
  const hint = (done: Lessons, now = {}, near: Plate | null = null) =>
    huntGuide(giant, me, near, done, { ...sight, ...now });
  const look = "Move the mouse to look around";
  expect(hint({}, { isLost: true })).toBe(look);
  expect(hint({}, { isLost: true, isBehind: true })).toBe(look);
  expect(hint({})).not.toBe(look);
  // Who has been on it a few times follows the arrow without a word.
  expect(hint({ stick: 3, fly: 1 }, { isLost: true })).toBe("");
  expect(hint({ stick: 3, fly: 1 }, { isLost: true, isBehind: true })).toBe(
    "It is behind you. Turn around",
  );
  // Thrown onto it by the giant, and never flown.
  expect(hint({ stick: 3 }, { aimed: giant.plates[0] })).toBe("Tap right mouse to fly in");
  me.state = "climb";
  const off = "Space to get off";
  expect(hint({ quick: 2 })).not.toBe(off);
  expect(hint({ quick: 2, arrive: 1 })).toBe(off);
  expect(hint({ quick: 3, off: 1 })).not.toBe(off);
  expect(hint({ quick: 9 })).not.toBe(off);
  // An open seam or a loose plate is worth more than the way off.
  const plate = giant.plates[0];
  expect(hint({ quick: 3 }, {}, plate)).toBe(off);
  plate.seam = true;
  expect(hint({ quick: 3 }, {}, plate)).toStartWith("Seam open!");
  plate.seam = false;
  plate.tear = plate.toughness * 0.8;
  expect(hint({ quick: 3 }, {}, plate)).toStartWith("Loose!");
});

test("inside, each thing about the guards stays until it was done, one at a time", () => {
  const none = { hits: 0, hurts: 0, dodges: 0, hooks: 0 };
  const first = guardLesson({ ...none, hits: 2 }, 0);
  const second = guardLesson({ ...none, hits: 3 }, 0);
  const third = guardLesson({ ...none, hits: 3, dodges: 1 }, 0);
  // Who is struck before they hit anything learns to dodge first.
  expect(guardLesson({ ...none, hurts: 1 }, 0)).toBe(second);
  expect(guardLesson({ ...none, hurts: 1, dodges: 1 }, 0)).toBe(first);
  expect(new Set([first, second, third, ""]).size).toBe(4);
  expect(guardLesson({ ...none, hits: 3, dodges: 1, hooks: 1 }, 0)).toBe("");
  expect(guardLesson(none, 1)).toBe("");
});

test("the village always names one next thing, and never one you cannot pay for", () => {
  const town = newTown(0);
  expect(nextStep(town).text).toContain("Breakpalm walks toward your town");
  town.hunts = 1;
  // A lost hunt with two plates.
  town.goods.bronze = 60;
  expect(nextStep(town).text).toStartWith("Build the longhouse first");
  expect(nextStep(town).build).toBe("longhouse");
  expect(refusal(town, "longhouse")).toBe("");
  town.goods = { ...town.goods, timber: 0, stone: 0, bronze: 0 };
  expect(nextStep(town).text).toContain("Bring it down");
  expect(nextStep(town).build).toBeUndefined();
  town.round.phase = "gather";
  expect(nextStep(town)).toMatchObject({ go: "Go to the shore" });
  expect(nextStep(town).text).toContain("portal to Keelpicker");
  town.round.phase = "portal";
  expect(nextStep(town).text).toContain("Keelpicker waits");
  town.round.map = 2;
  expect(nextStep(town).text).not.toContain("undefined");
});
