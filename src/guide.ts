import { CAMP } from "./sim/camp";
import type { Colossus } from "./sim/colossus";
import type { Fighter } from "./sim/fighter";
import type { Friend } from "./sim/friend";
import type { Giant, Plate } from "./sim/giant";
import type { Hushbill } from "./sim/hushbill";
import type { Keelpicker } from "./sim/keelpicker";
import { OPENING, type Opening } from "./sim/opening";
import { LANDS } from "./sim/round";
import { bite, canWrench, feelOf, type Stage, stageOf } from "./sim/stages";
import { T } from "./sim/tuning";
import type { Move } from "./sim/weapons";

/** How often each thing has been done. Its hint goes away once it is known. */
export type Lessons = Partial<
  Record<Move | "stick" | "fly" | "off" | "escape" | "over" | "seam" | "hand" | "bare", number>
>;
const KNOWN: Record<keyof Lessons, number> = {
  quick: 9,
  seam: 4,
  arrive: 3,
  heavy: 3,
  pass: 3,
  dive: 2,
  rise: 3,
  counter: 3,
  wrench: 2,
  stick: 3,
  fly: 1,
  off: 1,
  escape: 4,
  over: 3,
  hand: 3,
  bare: 2,
};
export const knows = (done: Lessons, what: keyof Lessons) => (done[what] ?? 0) >= KNOWN[what];

/** What the bar over a plate calls its state, and the move that suits it. */
export const STAGE_NAMES: Record<Stage, string> = {
  whole: "Whole armour",
  cracked: "Cracked",
  loose: "Loose",
  gone: "",
};

/** The words for the hook on a plate, the same everywhere. Held from the ground it does not fly. */
export const FLY = "Tap right mouse to fly in";
/** For whoever pressed too long for a tap and let go. Held, there is time for the second key. */
const HOLD = "Hold right mouse, then left mouse to fly in";

/**
 * Where to go in the opening. Nothing shines at the camp before it stands, and still that is the way.
 * Whoever has reached it is not sent back to it.
 */
export function wayOf(opening: Opening, me: Fighter) {
  if (!opening.isPrelude) return opening.light;
  return me.pos.z - CAMP.at.z > CAMP.near ? CAMP.at : null;
}

/**
 * The one thing to learn now, in the first minute of a first visit. Empty once it is done.
 * `isLost`: the place to go is out of the picture. `hasSlipped`: a hook in a plate was let go of
 * without a flight.
 */
export function openingGuide(
  opening: Opening,
  me: Fighter,
  near: Plate | null,
  aimed: Plate | null | undefined,
  isLost = false,
  hasSlipped = false,
) {
  const fly = hasSlipped ? HOLD : FLY;
  const { done, phase, light } = opening;
  if (phase !== "plate") {
    // Before anything else, also while the first small ones come. The hunter soon stops by itself.
    if (!done.ran) return "W to move";
    const strike = opening.isAttacked ? strikeGuide(opening, me) : "";
    // Who ran off the other way would strike small ones there until the time is up.
    return strike || (isLost ? "Move the mouse to look around" : "");
  }
  if (me.state === "climb") {
    if (done.cuts >= OPENING.blows || (done.cuts && opening.clung > OPENING.stays))
      return "Space to get off";
    if (near) return "Left mouse to cut";
    // Out of reach of every plate, but one glance and one tap away.
    return aimed ? fly : "Look at a plate";
  }
  const { hook } = me;
  if (hook && hook.flight <= 0) {
    if (!hook.plate) return me.state === "swing" ? "Let go to fly" : "";
    return near || me.state === "zip" ? "Left mouse to cut" : "Left mouse to fly in";
  }
  if (aimed) return fly;
  if (me.state !== "ground" || !light) return "";
  // Small ones only matter on the way. Under the plate they never take the place of its hint.
  const isFar = light.distanceTo(me.pos) > me.rig.range;
  const isAttacked = isFar && opening.isAttacked;
  const strike = isAttacked ? strikeGuide(opening, me) : "";
  if (strike) return strike;
  if (isLost) return "Move the mouse to look around";
  if (isAttacked) return "";
  return isFar ? "Run to the light" : "Aim at the light";
}

/** How to strike the small ones: three quick blows, then a heavy one. */
function strikeGuide({ done }: Opening, me: Fighter) {
  if (done.struck < 3) return "Left mouse to hit";
  if (done.heavy) return "";
  if (me.moves.charge >= 1) return "Let go!";
  return done.taught < OPENING.teach ? "Hold left mouse" : "";
}

/** What the hunter sees and did, for the words on the way to a plate. */
export interface Sight {
  aimed: Plate | null | undefined;
  /** The giant is out of sight. */
  isBehind: boolean;
  /** The plate to go to is out of the picture. */
  isLost: boolean;
  /** A hook in a plate was let go of without a flight. */
  hasSlipped: boolean;
}

/** The one hint of a hunt for Breakpalm. It has to carry somebody who never saw the opening. */
export function huntGuide(g: Giant, me: Fighter, near: Plate | null, done: Lessons, sight: Sight) {
  // The way off, between the first cuts and the moves that begin with it.
  const cuts = (done.quick ?? 0) + (done.arrive ?? 0) + (done.heavy ?? 0);
  // It waits for everything that is only there for a moment, and so is worth more.
  const isPlain =
    !near || (near.kind === "leg" && !near.seam && stageOf(near) !== "loose" && !me.hook?.plate);
  const isIdle = isPlain && me.moves.charge <= 0 && !me.moves.isClose;
  const canLeave = me.state === "climb" && isIdle && !g.low && !g.threatens(me);
  if (canLeave && cuts >= OPENING.blows && !knows(done, "quick") && !knows(done, "off"))
    return "Space to get off";
  return (g.chest.broken ? "" : fightGuide(g, me, near, done)) || wayGuide(g, me, done, sight);
}

/**
 * On the way to a plate, until somebody flew once and has clung to one a few times. For a hunt without the opening
 * these are the first words.
 */
function wayGuide(
  g: Giant,
  me: Fighter,
  done: Lessons,
  { aimed, isBehind, isLost, hasSlipped }: Sight,
) {
  // A blow of the giant can also throw somebody onto it, who then still does not know the hook.
  const isNew = !knows(done, "stick") || !knows(done, "fly");
  if (isNew && me.state === "tether" && me.hook?.plate && me.hook.flight <= 0)
    return "Left mouse to fly in";
  if (me.state !== "ground") return "";
  if (isNew && isLost && !g.chest.broken) return "Move the mouse to look around";
  if (isBehind) return "It is behind you. Turn around";
  if (!isNew) return "";
  if (aimed) return hasSlipped ? HOLD : FLY;
  return me.pos.distanceTo(g.body) > 95
    ? "Run with the company. W to move"
    : "Aim at a green plate";
}

/** What to do against Breakpalm right now: the move that fits this moment, until it is known. */
export function fightGuide(g: Giant, me: Fighter, near: Plate | null, done: Lessons) {
  const teach = (what: keyof Lessons, hint: string) => (knows(done, what) ? "" : hint);
  const { moves } = me;
  // The moves through the air come after the plain cut. Before it they only flash by.
  const canCut = knows(done, "quick");
  if (me.state === "down") return "Another hunter takes your place";
  const isOnGuard = !!g.resting && me.on?.box === g.resting;
  if (me.state === "climb" && g.threatens(me)) {
    if (g.slapIn === null && g.wipeIn !== null)
      return teach(
        "over",
        "Its hand wipes over this place. Space to get off, or climb at it and over",
      );
    return teach(
      "escape",
      g.slapIn === null
        ? "It stomps with this leg. Space to get off"
        : g.isSet
          ? isOnGuard
            ? "Now! Space, and it strikes its own hand"
            : "Now! Space to get off"
          : isOnGuard
            ? "Its other hand comes. Wait for the white ring"
            : g.plates[7].broken && g.plates[8].broken
              ? "It swings its head at its chest. Wait for the white ring"
              : "Its hand comes. Wait for the white ring",
    );
  }
  if (moves.isClose) return teach("counter", "It missed! Left mouse to strike back");
  const held = me.hook?.plate;
  if (held && me.hook!.flight <= 0 && canWrench(held) && me.state !== "zip")
    return teach(
      "wrench",
      near === held
        ? "Space: kick off and wrench the plate away"
        : "Space: fly in and wrench it off",
    );
  if (held && feelOf(bite(held, "arrive", me.cutter.bite)) === "deep") {
    if (me.state === "tether" && !near) return teach("arrive", "Left mouse to fly in and cut");
    if (me.state === "zip" && !moves.isDrawn && !moves.isFetching)
      return teach("arrive", "Left mouse to cut as you arrive");
  }
  if (moves.charge >= 1) return teach("heavy", "Let go!");
  const guard = guardHint(g, near, isOnGuard);
  if (guard) {
    const hint = teach(...guard);
    if (hint) return hint;
  }
  if (me.state === "air" || me.state === "swing") {
    // Leapt clear of a blow that is still coming: the answer is to wait for it.
    if (!canCut || moves.act || (moves.isFleeing && g.threatens(me))) return "";
    const isNear = g.plates.some(
      (p) => !p.broken && p.box.pos.distanceTo(me.pos) < me.cutter.pass.far,
    );
    if (!isNear) return "";
    const dive = teach("dive", "Hold left mouse to dive where you look");
    if (me.cut && stageOf(me.cut.plate) === "cracked" && me.vel.y < 0 && dive) return dive;
    return me.state === "air"
      ? teach("pass", "Tap left mouse to sweep past the plate")
      : me.vel.length() > me.cutter.pass.from
        ? teach("pass", "Tap left mouse as you swing past a plate")
        : "";
  }
  if (!near)
    return me.state === "climb" ? teach("stick", "Look at a plate, then tap right mouse") : "";
  const stage = stageOf(near);
  if (near.seam && stage !== "loose") {
    const next =
      me.state !== "climb" || !canCut
        ? "Hold left mouse, then let go"
        : stage === "cracked"
          ? "Space, then hold left mouse to dive"
          : "Leap sideways, then left mouse";
    return teach("seam", `Seam open! ${next}`);
  }
  if (stage === "whole") return teach("quick", "Three quick taps of left mouse");
  if (stage === "cracked")
    return (
      teach("heavy", "Cracked. Hold left mouse, then let go") ||
      (me.state === "climb" && canCut
        ? teach("dive", "Space, then hold left mouse: rise and dive")
        : "")
    );
  if (stage === "loose") {
    const wrench = teach("wrench", "Loose! Tap right mouse, then Space: wrench");
    const rise = canCut ? teach("rise", "Loose. Space, then left mouse at once") : "";
    if (me.state !== "climb") return "";
    return (done.wrench ?? 0) > (done.rise ?? 0) ? rise || wrench : wrench || rise;
  }
  return "";
}

/** What to do about the hand on its wound, and which lesson that belongs to. */
function guardHint(
  g: Giant,
  near: Plate | null,
  isOnGuard: boolean,
): [keyof Lessons, string] | null {
  if (g.bareFor > 0 && !g.chest.broken) return ["bare", "The chest is bare. Cut it now!"];
  if (!g.resting || g.low) return null;
  if (isOnGuard) return ["hand", "Cut this hand, or stay until the other one strikes at you"];
  return near === g.chest ? ["hand", "Cut the open half, or land on the hand that guards"] : null;
}

/** How to fight the guards inside, one thing after another. Each stays until it was done. */
export function guardLesson(
  { hits, hurts, dodges, hooks }: Record<"hits" | "hurts" | "dodges" | "hooks", number>,
  area: number,
) {
  if (area !== 0) return "";
  // Who was struck needs to know that first, also before the first hit of their own.
  if (!dodges && (hurts || hits >= 3)) return "A mask glows before it strikes. Space to dodge";
  if (hits < 3) return "Left mouse to hit";
  return hooks ? "" : "Right mouse on a guard pulls it close";
}

/** What the screen says on foot about a giant that hunts by sound. Empty when nothing is urgent. */
export function hearing(g: Colossus, me: Fighter, knowsQuiet: boolean) {
  if (!g.listens || me.state !== "ground") return "";
  if (g.mood === "slam" && g.clock > 2 && g.clock < 4.6) return "Its hand is down. Run up it";
  if (g.heard.who !== me.id || g.heard.loud < 0.3) return "";
  if (g.heard.call) return "It heard the horn. Its hand comes down where you blew it";
  return knowsQuiet ? "" : "It is blind, but it hears you run. Hold Shift to walk quietly";
}

/** What the screen says during the second hunt. */
export function keelGuide(g: Keelpicker, me: Fighter) {
  const { lane } = g;
  const goal =
    g.mood === "shake"
      ? "It is shaking you off!"
      : g.hubPlate.broken
        ? "The hub is open. Hook into the light"
        : g.low
          ? "The wheel is down! Hook the plate over the hub"
          : g.mood === "eat"
            ? "It eats a pier and mends its armour"
            : lane
              ? "It rolls! Get off the lane"
              : "Tear two ringed plates off the wheel";
  let hint = "";
  if (me.state === "down") hint = "Another fighter takes your place";
  else if (lane)
    hint = lane.sure
      ? "It can no longer turn. Run to the side"
      : "It rolls where you stand. Lead it";
  else if (g.jammed) hint = "The cables jammed the wheel";
  else if (g.mood === "brace")
    hint =
      me.state !== "tether"
        ? "It digs in. Hook a plate at the front of the wheel"
        : "Keep holding while it heaves. The call brings cables to the other side";
  else if (g.mood === "walk" && !g.hubPlate.broken)
    hint = "Wait beside the wheel until it digs its claws in";
  return { goal, hint };
}

/** What the screen says during the hunt for the giant that breathes. */
export function breathGuide(g: Hushbill, me: Fighter) {
  const { breath } = g;
  const pulling = me.state === "tether";
  const goal =
    g.mood === "shake"
      ? "It is shaking you off!"
      : g.reed.broken
        ? "The reed is gone. Hook into the light"
        : g.low
          ? "It is out of breath! Hook the reed on its chest"
          : breath === "hush"
            ? "Silence. It stabs!"
            : "Tear two shutters off its sides";
  let hint = "";
  if (me.state === "down") hint = "Another fighter takes your place";
  else if (g.mood === "shake" && me.onGiant) hint = "Hold Shift to hang on";
  else if (g.low || g.reed.broken) hint = pulling ? "Keep holding while it gasps" : "";
  else if (breath === "hush")
    hint = pulling ? "Let go and get off the gold spot" : "Get off the gold spot";
  else if (breath === "in")
    hint = pulling ? "Keep holding. Haul with every gulp" : "Hold Shift to plant your lance";
  else if (breath === "whistle")
    hint = pulling
      ? "Hold on. It is about to breathe in"
      : "It whistles. Hook a shutter on its side";
  else if (breath === "out") hint = "Stay beside it until it whistles";
  return { goal, hint };
}

const and = (names: string[]) => names.join(", ").replace(/, ([^,]*)$/, " and $1");

/** What the screen says after the last land, about the hearts you took and those you left. */
export function farewell(spared: readonly number[]) {
  const asleep = LANDS.filter((_, map) => spared.includes(map));
  const taken = LANDS.filter((_, map) => !spared.includes(map));
  const parts: string[] = [];
  if (asleep.length)
    parts.push(
      `You spared ${and(asleep)}, and the land grows around ${asleep.length > 1 ? "them" : "it"}.`,
    );
  if (taken.length)
    parts.push(
      `You took the heart${taken.length > 1 ? "s" : ""} of ${and(taken)}, and new land was born.`,
    );
  return parts.join(" ");
}

/** What the screen says while a giant you spared is there. Null when it has nothing to add. */
export function friendGuide(friends: readonly Friend[], g: Hushbill, me: Fighter) {
  const friend = friends.find((f) => f.state === "coming" || f.state === "helping");
  if (!friend || g.reed.broken || me.state === "down" || g.mood === "shake") return null;
  const name = LANDS[friend.map];
  if (g.isPinned)
    return {
      goal: `${name} holds its bill down!`,
      hint:
        me.state === "tether" ? "Keep holding while it heaves" : "Hook a shutter while it heaves",
    };
  if (g.mood === "rest" && friend.map === 1)
    return {
      goal: `${name} took its legs away!`,
      hint:
        me.state === "tether"
          ? "Keep holding while it gasps"
          : "It is down. Hook the reed or a shutter",
    };
  // The bill goes for the friend's hand, so only those right under it have to move.
  const strikes = g.breath === "hush" || (g.mood === "stab" && g.clock < 0.5);
  if (friend.map === 0 && friend.state === "helping" && strikes) {
    if (Math.hypot(me.pos.x - g.aim.x, me.pos.z - g.aim.z) < T.hit.stab.ring) return null;
    return {
      goal: `It stabs at ${name}!`,
      hint: me.state === "tether" ? "Keep holding. It is not after you" : "Hook a shutter now",
    };
  }
  if (friend.state !== "coming" || g.low) return null;
  return {
    goal: `${name} heard you. You spared it, and it comes`,
    hint: breathGuide(g, me).hint,
  };
}
