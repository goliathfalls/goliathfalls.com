/** Plays hunts against Breakpalm and notes how they went, for `measure.ts` and the tests. */
import { Vector3 } from "three";
import { choose, createBot, enter, HANDS } from "../src/sim/bot";
import { random } from "../src/sim/boxes";
import { type Fighter, type Input, idle } from "../src/sim/fighter";
import type { Giant, Plate } from "../src/sim/giant";
import { canWrench, stageOf } from "../src/sim/stages";
import type { Move } from "../src/sim/weapons";
import { eye, World } from "../src/sim/world";

export type Player = (world: World, me: Fighter) => Input;
export const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
/** From this close on you could attack. */
const REACHED = 68;

export const good = (): Player => createBot();

/**
 * Gets there with the hook like anyone, and then knows one button: held, or tapped six times a
 * second. With `flees` it also leaps clear of every blow and comes back to go on as before.
 */
export function oneButton(how: "hold" | "tap", only: number | null = null, flees = false): Player {
  let goal: Plate | null = null;
  let fled = -9;
  let step = 0;
  let tries = 0;
  let isThere = false;
  return (world, me) => {
    const input = idle();
    const g = world.giant as Giant;
    const from = eye(me, input.look.clone());
    step++;
    const face = (p: typeof from) => {
      input.look.copy(p).sub(from).normalize();
    };
    const hook = () => {
      input.hook = !me.hook && step % 12 === 0;
    };
    if (g.chest.broken) return enter(world, g, me, input, face, hook);
    if (only !== null) goal = g.plates[only];
    else if (!goal || goal.broken || (g.low && goal !== g.chest && me.state !== "climb"))
      goal = choose(g, me);
    face(goal.box.pos);
    isThere ||= me.state === "climb";
    const strike = how === "hold" ? isThere : step % 10 < 4;
    if (how === "hold") input.strike = strike;
    const far = from.distanceTo(goal.box.pos);
    if (flees) {
      const left = g.slapIn ?? g.wipeIn ?? g.stompIn ?? 9;
      if (me.state === "climb" && g.threatens(me) && left < 0.5) {
        input.look.copy(from).sub(g.body).setY(0).normalize();
        input.y = 1;
        input.dodge = !me.held.dodge;
        fled = world.time;
        return input;
      }
      if (me.state === "air" && world.time - fled < 0.8) return input;
      // It knows no answer to a dodge, so it lets that moment pass.
      if (me.state === "climb" && me.moves.canCounter) return input;
    }
    if (me.state === "climb") {
      if (world.gap(goal, me) < me.cutter.reach) input.strike = strike;
      else {
        const other = world.plateNear(me, input.look);
        if (other && other.kind !== "hand" && only === null) goal = other;
        else if (world.aimAt(from, input.look)?.plate === goal) hook();
        else {
          input.look.copy(from).sub(g.body).setY(0).normalize();
          input.y = 1;
          input.dodge = step % 12 === 0;
        }
      }
    } else if (me.hook) {
      if (me.state === "zip") input.strike = strike;
    } else if (me.state === "air") {
      if (far < me.rig.range - 4) hook();
    } else if (me.state === "ground") {
      const across = Math.hypot(goal.box.pos.x - me.pos.x, goal.box.pos.z - me.pos.z);
      if (far < me.rig.range - 6 && world.aimAt(from, input.look)?.plate === goal) hook();
      else if (across > 24) input.y = 1;
      else {
        input.x = 1;
        if (++tries > 90 && only === null) {
          tries = 0;
          const look = input.look.clone();
          goal =
            g.plates.find(
              (p) =>
                !p.broken &&
                world.aimAt(from, look.copy(p.box.pos).sub(from).normalize())?.plate === p,
            ) ?? goal;
        }
      }
    }
    return input;
  };
}

/** Uses every move, but takes three times as long between two actions, and half the blows miss. */
export function slow(seed: number): Player {
  const mind = createBot(false, { ...HANDS, react: 0.5, pause: 3 * HANDS.pause, greed: 0.4 });
  const rand = random(seed * 7919);
  let isPressed = false;
  let isMissed = false;
  return (world, me) => {
    const input = mind(world, me);
    if (input.strike && !isPressed) isMissed = rand() < 0.5;
    isPressed = input.strike;
    if (isMissed) input.strike = false;
    return input;
  };
}

/**
 * Someone who hunts for the first time. They see everything half a second late, miss a third of
 * their hooks, tap, and stop now and then to look around. They follow the mark on the screen, and take
 * another plate when it leads behind the stone. What the game tells them they learn by
 * and by: to leap away from a blow, to hold for a heavy one, to wrench off what hangs loose.
 */
export function newcomer(seed: number): Player {
  const rand = random(seed * 104729);
  const between = (low: number, high: number) => low + (high - low) * rand();
  const dt = 1 / 60;
  /** Seconds of cracked and of loose armour in front of them, until they try the move for it. */
  const learns = { heavy: between(5, 15), wrench: between(6, 14) };
  const felt = { heavy: 0, wrench: 0 };
  let goal: Plate | null = null;
  let pause = 0;
  let still = between(1, 2.5);
  let untilLook = between(10, 20);
  let hold = 0;
  let isHeavy = false;
  let row = 0;
  let seen = 0;
  let threats = 0;
  let sees = 0;
  let willFlee = false;
  let ringSeen = 0;
  let willDodge = false;
  let fled = 9;
  let lost = 0;
  /** Seconds on foot since they last looked for another plate. */
  let afoot = 0;
  let side = 1;
  let wrenching = 0;
  let was = "";
  const miss = { x: 0, y: 0 };
  return (world, me) => {
    const input = idle();
    const g = world.giant as Giant;
    const from = eye(me, input.look.clone());
    pause = Math.max(0, pause - dt);
    hold = Math.max(0, hold - dt);
    fled += dt;
    if (me.state === "ground" && was !== "ground" && was !== "") still = between(0.8, 2.2);
    was = me.state;
    const face = (p: typeof from) => {
      input.look.copy(p).sub(from).normalize();
    };
    /** One hook in three goes wide, and it takes a moment to throw the next. */
    const hook = () => {
      if (pause > 0 || me.held.hook || me.hook) return;
      const isWide = rand() < 1 / 3;
      miss.x = isWide ? (rand() < 0.5 ? -1 : 1) * between(0.15, 0.4) : between(-0.03, 0.03);
      miss.y = isWide ? between(-0.1, 0.3) : between(-0.03, 0.03);
      const across = input.look
        .clone()
        .cross(from.clone().set(0, 1, 0))
        .normalize();
      input.look.addScaledVector(across, miss.x);
      input.look.y += miss.y;
      input.look.normalize();
      input.hook = true;
      pause = between(0.7, 1.3);
    };
    if (me.state !== "ground") afoot = 0;
    if (me.state === "down") return input;
    if (g.chest.broken) return enter(world, g, me, input, face, hook);

    // They follow the mark on the screen.
    if (!goal || goal.broken || (g.low && goal !== g.chest && me.state !== "climb"))
      goal = choose(g, me);
    face(goal.middle(from.clone()));

    const isThreatened = me.state === "climb" && g.threatens(me);
    if (!isThreatened) seen = 0;
    else {
      if (seen === 0) {
        threats++;
        sees = between(0.4, 0.6);
        willFlee = rand() < Math.min(0.8, 0.3 + 0.08 * threats);
      }
      seen += dt;
      if (willFlee && seen > sees) {
        input.look.copy(from).sub(g.body).setY(0).normalize();
        input.y = 1;
        input.dodge = !me.held.dodge;
        fled = 0;
        hold = 0;
        return input;
      }
    }

    if (me.state === "climb") {
      const near = world.plateNear(me, input.look);
      if (near) {
        goal = near;
        face(near.middle(from.clone()));
        lost = 0;
        const stage = stageOf(near);
        if (stage === "cracked") felt.heavy += dt;
        if (stage === "loose") felt.wrench += dt;
        if (wrenching > 0 && me.hook?.plate === near) {
          wrenching -= dt;
          input.hook = true;
          if (me.hook.flight <= 0 && pause <= 0) {
            input.dodge = !me.held.dodge;
            pause = 0.5;
          }
          return input;
        }
        if (hold > 0) {
          input.strike = true;
          return input;
        }
        if (isHeavy) {
          isHeavy = false;
          pause = between(0.3, 0.8);
        }
        if (pause > 0 || me.moves.busy > 0.1) return input;
        if (canWrench(near) && felt.wrench > learns.wrench && rand() < 0.5) {
          hook();
          wrenching = 2;
          return input;
        }
        if (stage !== "whole" && felt.heavy + felt.wrench > learns.heavy && rand() < 0.5) {
          isHeavy = true;
          hold = between(0.45, 0.9);
          input.strike = true;
          return input;
        }
        // Taps, a few in a row, then a look at what came of it.
        input.strike = !me.held.strike;
        hold = 0.05;
        row++;
        pause = row % 5 ? between(0.15, 0.3) : between(0.5, 1.2);
        return input;
      }
      // On bare stone: climb toward the mark, and hook it once it shows.
      lost += dt;
      if (world.aimAt(from, input.look, me.rig.range)?.plate === goal) hook();
      input.y = 1;
      if (lost > 3) {
        lost = 0;
        input.look.copy(from).sub(g.body).setY(0).normalize();
        input.dodge = !me.held.dodge;
      }
      return input;
    }
    wrenching = 0;
    if (me.hook) {
      if (me.state === "zip" && world.gap(goal, me) < 14 && rand() < 0.04) input.strike = true;
      // Hanging somewhere they did not mean to: let go after a moment.
      if (me.state === "swing") {
        lost += dt;
        input.hook = lost < 1.5;
        if (lost >= 1.5) lost = 0;
      }
      return input;
    }
    const far = from.distanceTo(goal.box.pos);
    const isInSight = () => world.aimAt(from, input.look, me.rig.range)?.plate === goal;
    if (me.state === "air") {
      if (fled > 0.7 && far < me.rig.range && isInSight()) hook();
      return input;
    }

    // On foot.
    const ring = world.rings.some((r) => {
      const gap = Math.hypot(me.pos.x - r.at.x, me.pos.z - r.at.z) - r.radius;
      return gap > 0 && gap < 12;
    });
    if (!ring) ringSeen = 0;
    else {
      if (ringSeen === 0) willDodge = rand() < 0.5;
      ringSeen += dt;
      if (willDodge && ringSeen > 0.4) {
        input.dodge = me.dodgeWait <= 0;
        input.y = -1;
        return input;
      }
    }
    untilLook -= dt;
    if (untilLook < 0) {
      untilLook = between(12, 25);
      still = between(1, 2.5);
    }
    if (still > 0) {
      still -= dt;
      return input;
    }
    afoot += dt;
    if (afoot > 3 && !isInSight()) {
      // The mark leads behind the stone, and there is another plate in plain sight.
      afoot = 0;
      const look = input.look.clone();
      const other = g.plates.find(
        (p) =>
          !p.broken &&
          world.aimAt(from, p.middle(look).sub(from).normalize(), me.rig.range)?.plate === p,
      );
      if (other) {
        goal = other;
        face(goal.middle(from.clone()));
      }
    }
    const across = Math.hypot(goal.box.pos.x - me.pos.x, goal.box.pos.z - me.pos.z);
    if (far < me.rig.range - 4 && isInSight()) hook();
    else if (across > 30 && lost < 4) input.y = 1;
    else {
      // The mark is behind something: walk around it.
      input.x = side;
      input.y = across > 50 ? 1 : 0;
      if (lost > 9) {
        lost = 0;
        side = rand() < 0.5 ? 1 : -1;
      }
    }
    lost += dt;
    return input;
  };
}

export function hunt(seed: number, player: Player, most = 400) {
  const world = new World(seed);
  const me = world.join()!;
  const own = world as unknown as {
    stepPerson(...a: unknown[]): void;
    tear(p: Plate, ...a: unknown[]): void;
    tearOff(p: Plate): void;
  };
  // Only what these hands tear counts, not what the company does.
  let isMine = false;
  let mine = 0;
  const step = own.stepPerson.bind(world);
  own.stepPerson = (...a) => {
    isMine = true;
    step(...a);
    isMine = false;
  };
  const tear = own.tear.bind(world);
  own.tear = (p, ...a) => {
    const was = p.tear;
    tear(p, ...a);
    if (isMine && p.tear - was > 0.03) mine += p.tear - was;
  };
  const used = new Map<Move, number>();
  let row = 0;
  let taps = 0;
  const use = (m: Move) => {
    used.set(m, (used.get(m) ?? 0) + 1);
    row = m === "quick" ? row + 1 : 0;
    taps = Math.max(taps, row);
  };
  const off = own.tearOff.bind(world);
  own.tearOff = (p) => {
    if (isMine) mine += p.toughness - p.tear;
    off(p);
  };
  let reached = -1;
  let first = -1;
  let last = 0;
  let longest = 0;
  let busy = 0;
  let fight = 0;
  let hurts = 0;
  let fallen = 0;
  while (world.outcome === "fighting" && world.time < most) {
    const was = mine;
    world.send(me.id, player(world, me));
    world.step();
    for (const e of world.events) {
      if (e.type === "hurt" && e.who === me.id) hurts++;
      if (e.type === "takeover") fallen++;
      if (e.type === "blow" && e.who === me.id) use(e.move);
    }
    const { body } = world.giant;
    if (first < 0 && mine > was) first = world.time;
    if (reached < 0 && (mine > 0 || Math.hypot(me.pos.x - body.x, me.pos.z - body.z) < REACHED))
      reached = last = world.time;
    if (reached < 0 || world.giant.chest.broken) continue;
    fight++;
    if (mine > was) {
      longest = Math.max(longest, world.time - last);
      last = world.time;
    }
    if (world.time - last < 0.6) busy++;
  }
  return {
    row: {
      won: world.outcome === "won" ? 1 : 0,
      first,
      gap: longest,
      busy: busy / Math.max(1, fight),
      length: world.time,
      hurts,
      fallen,
      moves: used.size,
      taps,
    },
    used,
  };
}

/**
 * Seconds one player, put on a thigh plate, needs to take it off a giant that stands still and
 * never strikes. With `until` below 1, only until that share of it is cut.
 */
export function alone(player: Player, most = 240, until = 1) {
  const world = new World(1, 0, 1);
  const me = world.join()!;
  const g = world.giant as Giant;
  Object.assign(world, { decide: () => {}, hurt: () => {} });
  g.step = () => {
    g.events = [];
    for (const p of [...g.parts, ...g.plates.map((q) => q.box)]) p.remember();
  };
  const plate = g.plates[0];
  // A scratch on it, so that every player picks the same one.
  plate.tear = 1;
  const local = new Vector3(0, -3, plate.part.half.z);
  me.on = { box: plate.part, face: { axis: 2, sign: 1 }, local };
  me.state = "climb";
  plate.part.toWorld(local, me.pos);
  while (!plate.broken && plate.tear < plate.toughness * until && world.time < most) {
    world.send(me.id, player(world, me));
    world.step();
  }
  return world.time;
}
