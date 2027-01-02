// First, so that the speed report sees when the script starts.
import "./marks";
import { type Camera, Vector3 } from "three";
import {
  breathGuide,
  farewell,
  friendGuide,
  guardLesson,
  hearing,
  huntGuide,
  keelGuide,
  type Lessons,
  openingGuide,
  STAGE_NAMES,
  wayOf,
} from "./guide";
import { Controls } from "./input";
import { load, whenLoaded } from "./loading";
import { forSpeed, mark, withSpeed } from "./marks";
import { openNumbers } from "./numbers/open";
import { hasTools } from "./numbers/origin";
import { Ahead } from "./render/ahead";
import { watchLook } from "./render/camera";
import { PageSound } from "./render/ears";
import Forge from "./render/forge.worker?worker&inline";
import type { InsideView } from "./render/inside";
import { View } from "./render/scene";
import { openTape } from "./replay";
import { createBot } from "./sim/bot";
import { calmBot } from "./sim/calm-bot";
import { CAMP, woodFor } from "./sim/camp";
import type { Colossus } from "./sim/colossus";
import { type Fighter, type Input, idle } from "./sim/fighter";
import { rig } from "./sim/gear";
import { Giant, type Plate } from "./sim/giant";
import { addGoods, type Goods, noGoods } from "./sim/goods";
import { Hollow } from "./sim/hollow";
import { createHollowBot } from "./sim/hollow-bot";
import { Hushbill } from "./sim/hushbill";
import { createHushbillBot } from "./sim/hushbill-bot";
import { HEART, Inside, WAYS } from "./sim/inside";
import { createInsideBot } from "./sim/inside-bot";
import { Keelpicker } from "./sim/keelpicker";
import { createKeelpickerBot } from "./sim/keelpicker-bot";
import { bodyGood, isDone, LANDS } from "./sim/round";
import { stageOf, WORN, worn } from "./sim/stages";
import { createSwingBot } from "./sim/swing-bot";
import { DYES, type Ending, isUntried, perks } from "./sim/town";
import { T } from "./sim/tuning";
import { CUTTERS } from "./sim/weapons";
import { eye, World } from "./sim/world";
import { canGive, gainText, goodsText } from "./town/goods";
import { openTown } from "./town/store";
import { hollowStep, insideStep, type Mark, type Step, shoreStep } from "./way";
import { INTRO_TIME, INTROS, pressTo, sayFor } from "./words";

const $ = <E extends HTMLElement>(id: string) => document.getElementById(id) as E;
/** Only the online version is built with the address of its website. The ZIP has no outside links. */
const website: string | undefined = import.meta.env.VITE_WEBSITE;
if (website) {
  const about = document.createElement("a");
  about.textContent = "About the game";
  about.href = website;
  // A new tab, so that a hunt on pause stays open.
  about.target = "_blank";
  about.rel = "noopener";
  $("more").append(about);
}
const town = openTown();
const numbers = withSpeed(openNumbers(town));
const query = forSpeed(new URLSearchParams(location.search));
/** Opened with a tool parameter: nobody is greeted, and nothing starts by itself. */
const isTool = hasTools(query);
/** A first visit begins with the opening. Built with `VITE_OPENING=off`, it begins at the camp. */
const hasOpening = import.meta.env.VITE_OPENING !== "off" || query.has("opening");
/** `?bot` lets the computer play. Used for checks on other machines and for recordings. */
const tape = openTape(query);
const watching = query.has("bot") || tape.isReplay;
const seed = tape.replay?.seed ?? (Number(query.get("seed")) || (Math.random() * 1e9) | 0);

/** Every map has its own giant. `?map=1` opens the second hunt. */
const mapOf = () => {
  const { round } = town.read();
  return isDone(round) ? 0 : round.map;
};
const map = tape.replay?.map ?? (query.has("map") ? Number(query.get("map")) || 0 : mapOf());
const world = new World(
  seed,
  map,
  tape.replay?.size ?? (Number(query.get("company")) || T.company.size),
  // Milder until the village has beaten Breakpalm once.
  tape.replay ? tape.replay.isFirst : map === 0 && !watching && !town.read().fallen.breakpalm,
);
/** The giants you spared come to help in the last hunt. `?friends=0,1` brings them for a look. */
world.invite(
  query.has("friends")
    ? (query.get("friends") ?? "").split(",").filter(Boolean).map(Number)
    : watching
      ? []
      : town.read().round.friends,
);
const outside = world.join()!;
mark("world");
tape.begin(world, seed);
/** The hunter you control now. Going inside gives you a fresh one. */
let me: Fighter = outside;
let hall: Inside | null = null;
let hallView: InsideView | null = null;
/** The heart was left in place, so the giant sleeps on the shore instead of lying dead. */
let spared = query.get("bot") === "spare" || query.has("spared");
/** What you carried out of the body so far. The shared goal of a map takes it from here. */
const spoils = noGoods();
let visits = 0;
const sound = new PageSound(world.map);
if (!watching && !query.has("manual")) sound.wake();
const view = openView();
mark("view");
/** Makes the next hall ready while you are still outside. */
const ahead = new Ahead(view.renderer, view.quality, () => new Forge());
/** The country in this giant. How many can follow you in is known at the wound. */
const country = new Inside(seed, 1, 1, WAYS[world.map]);
let den: Hollow | null = null;
const controls = new Controls($("view"));
numbers.watch(world, view, controls, () => hall);
const bot =
  query.get("bot") === "swing"
    ? createSwingBot()
    : world.map === 2
      ? createHushbillBot()
      : world.map === 1
        ? createKeelpickerBot(query.get("bot") === "jam")
        : createBot(query.get("bot") === "bait");
const insideBot = createInsideBot(query.get("bot") === "spare" ? "spare" : "take");
const hollowBot = createHollowBot();

/** What the gold button in the menu does, such as "hunt". It is clicked or tapped. */
let asked = "hunt";
function ask(what = asked) {
  asked = what;
  $("play").textContent = pressTo(controls.hands, what, controls.padName);
}
/** A text in the words of what the player holds. */
const say = (text: string) => sayFor(controls.hands, text, controls.padName);
/** The keys that stand in the page itself. */
const caps = [...document.querySelectorAll<HTMLElement>("#hud kbd:not(.thumbs)")].map((cap) => ({
  cap,
  text: cap.textContent ?? "",
}));
let held = "";
/** Somebody put the mouse down and took a controller, or the other way round. */
function nameKeys() {
  const now = `${controls.hands} ${controls.padName}`;
  if (now === held) return;
  held = now;
  ask();
  for (const { cap, text } of caps) cap.textContent = say(text);
}
/** One line under the title, or none. */
function lead(text: string) {
  $("lead").textContent = text;
  $("lead").hidden = !text;
}
ask();

let started = watching;
/** False only until the first hunt starts. The menu then shows the town instead of the battle. */
let begun = watching;
let time = 0;
let last = performance.now();
let behind = 0;
let freeze = 0;
let flash = 0;
/** Golden light that fills the screen when you pass through the wound. */
let light = 0;
/** Frames spent walking quietly. After a second or two the hint about it goes away. */
let crept = 0;
/** Swings done so far. */
let swung = 0;
let wasSwinging = false;
/** What the player has done so far. The hint for a move goes away once it is known. */
const lessons: Lessons = {};
const learn = (what: keyof Lessons) => {
  lessons[what] = (lessons[what] ?? 0) + 1;
};
let ended = false;
/** Nobody has hunted for this town before. */
let isFirstHunt = false;
/** Seconds left to watch the giant go down before you are inside it. */
let falling = 0;
/** The town is looked at once a second, so a building finished during the hunt appears in it. */
let nextVisit = 0;
let home = town.read();
/** You came out for the first time, so the company fills the portal before your eyes. */
let isFirstTrip = false;
let isFilling = false;
let dyed = "";
/** What the button in the menu does after something ended. */
let onward = () => location.reload();
const look = new Vector3(0, 0, -1);
const from = new Vector3();
const shown = new Vector3(0, 0, -1);

/** Some computers have 3D switched off. Say so instead of showing a dead page. */
function openView() {
  try {
    return new View($<HTMLCanvasElement>("view"), world, !query.has("manual"));
  } catch (error) {
    $("menu").hidden = false;
    $("title").textContent = "No 3D here";
    $("lead").textContent =
      "This browser could not start 3D graphics. Turn on hardware acceleration in its settings, or try another browser.";
    $("lead").hidden = false;
    $("play").hidden = true;
    throw error;
  }
}

/** Brings the town into the hunt: its buildings, what they give, and the coat of your hunter. */
function visitTown(now: number) {
  if (now < nextVisit) return;
  nextVisit = now + 1000;
  const state = town.read();
  home = state;
  view.town.sync(state);
  // A hunt played by the computer is the same for everyone.
  if (!watching) {
    world.supply(perks(state));
    outside.rig = me.rig = rig(state.gear);
    outside.moves.cutter = me.moves.cutter = CUTTERS[state.gear.weapons[0].id];
    const { phase } = state.round;
    world.portalOpen = phase === "portal" && !isFilling;
    view.isWaiting = phase === "gather" || isFilling;
    tape.equip(state.gear);
    if (!begun && isDone(state.round)) ask("begin again");
    else if (!begun && state.round.phase !== "hunt") {
      lead(
        state.round.phase === "portal"
          ? "The portal is open."
          : `The way on lies in the body of ${LANDS[state.round.map]}.`,
      );
      ask("go to the shore");
    }
    drawWay();
  }
  const dye = state.hunter && DYES[state.hunter.dye];
  if (!dye || dye === dyed) return;
  dyed = dye;
  view.dye(dye);
}

/** The giant of this map lies dead or asleep already, so the title shows the town instead. */
const mapIsDown = () => !isTool && home.round.phase !== "hunt" && !isDone(home.round);

/** In the menu: the way to give the portal what it needs without leaving the shore. */
function drawWay() {
  const { round, goods } = town.read();
  $("opening").hidden =
    !hasOpening || begun || isTool || round.phase !== "hunt" || !world.giant.isDirect;
  // After the first hunt there is one way on: the village.
  $("give").hidden = onward === meet || !canGive(round, goods);
  // Thumbs need no list of keys, so for them the panel may have nothing in it.
  const isPhone = document.body.classList.contains("touched");
  $("controls").hidden = isPhone && !website && $("opening").hidden;
}
$("give").onclick = async () => {
  const error = await town.give();
  nextVisit = 0;
  drawWay();
  if (!error) return;
  $("spoils").textContent = error;
  $("spoils").hidden = false;
};

for (const row of document.querySelectorAll<HTMLElement>("[data-fight]"))
  row.hidden = (row.dataset.fight === "cut") !== world.giant.isDirect;
$("cable").style.setProperty("--cracks", `${T.stages[0] * 100}%`);
$("cable").style.setProperty("--span", `${(T.stages[1] - T.stages[0]) * 100}%`);
$("intro").querySelector("strong")!.textContent = LANDS[world.map];
$("intro").querySelector("p")!.textContent = INTROS[world.map];

const scale = (id: string, k: number) => {
  $(id).style.transform = `scaleX(${Math.min(1, Math.max(0, k))})`;
};

/** The crosshair stays on what is aimed at while the lens turns toward the hook. */
let shifted = "";
/** As far down and to the sides, in pixels, as the goal and the plate's bar reach. */
const GOAL = { down: 90, wide: 320 };
function placeCross() {
  const s = hall ? null : view.shift;
  const x = s ? (s.x * innerWidth) / 2 : 0;
  const y = s ? (-s.y * innerHeight) / 2 : 0;
  const at = x || y ? `${x.toFixed(1)}px ${y.toFixed(1)}px` : "";
  if (at === shifted) return;
  shifted = at;
  $("cross").style.translate = at;
  // The circle has to stay on what it aims at, so the words step back instead.
  const isOver = innerHeight / 2 + y < GOAL.down && Math.abs(x) < GOAL.wide;
  $("goal").classList.toggle("behind", isOver);
}

/** Where the crosshair points. */
const sight = (out: Vector3) => (!hall && view.swung ? out.copy(view.swung) : controls.look(out));

/** Point the throw at what the crosshair covers, even though the camera sits behind the player. */
function aimed(input: Input) {
  // The lens of the opening stands somewhere else. The hunter aims where they look.
  if (!hall && view.isAway) return input;
  const camera = (hallView ?? view).camera;
  const dir = (!hall && view.swung) || input.look;
  const aim = (hall ?? world).aimAt(camera.position, dir, me.rig.range + 12);
  const target = aim ? aim.point : from.copy(camera.position).addScaledVector(dir, me.rig.range);
  input.look = target.clone().sub(eye(me, new Vector3())).normalize();
  return input;
}

function react() {
  for (const e of world.events) {
    switch (e.type) {
      case "impact":
        sound.impact(view.kick(e.at, e.size));
        break;
      case "hook":
        if (me.hook) sound.hook(e.plate);
        break;
      case "miss":
        sound.throwing();
        break;
      case "flow":
        if (e.who === me.id) {
          view.flow(e.part, e.speed);
          if (e.part !== "run") sound.throwing();
        }
        break;
      case "mend":
        view.mend(e.plate);
        sound.rip();
        break;
      case "rip":
        view.rip(e.plate);
        sound.rip();
        // Cut off by a blow, it has the weight of the blow. Torn off by the giant, the picture stops.
        if (!world.giant.isDirect) freeze = 0.09;
        break;
      case "snap":
        sound.snap();
        break;
      case "hurt":
        if (e.who === me.id) {
          flash = Math.min(0.8, 0.25 + e.damage / 90);
          sound.hurt();
        }
        break;
      case "strike":
        if (e.who === me.id) view.strike(e.at, e.hit);
        sound.strike(e.hit);
        break;
      case "whiff":
        if (e.who === me.id && e.move !== "pass") sound.blow(e.move, false, 0, "fair");
        break;
      case "blow": {
        if (e.who !== me.id) break;
        const { move, weight, feel } = e;
        sound.blow(move, true, weight, feel);
        if (e.seam) learn("seam");
        if (move === "arrive") {
          view.arrive(e.at, feel, me);
          learn(move);
          break;
        }
        if (move === "pass") {
          view.pass(e.at, e.speed, me);
        } else {
          view.blow(e.at, move, weight, feel, me);
        }
        if (feel !== "dull") learn(move);
        break;
      }
      case "warn":
        if (e.who === me.id) sound.warn(e.kind !== "set");
        if (e.kind === "wipe") isWipedAt = e.who === me.id;
        break;
      case "bared":
        learn("hand");
        break;
      case "wiped":
        sound.impact(view.wipe(e.at));
        // It came for you, and you got over it or round it.
        if (isWipedAt && me.sinceHurt > T.wipe.slide) learn("over");
        isWipedAt = false;
        break;
      case "seam":
        if (e.who === me.id) {
          view.seam();
          sound.seam();
        }
        break;
      case "wound":
        if (e.who === me.id) sound.wound();
        break;
      case "evaded":
        if (e.who !== me.id) break;
        sound.evaded();
        learn("escape");
        break;
      case "stage": {
        // Coming off has its own event, `rip`.
        if (e.to !== "cracked" && e.to !== "loose") break;
        const stage = WORN.indexOf(e.to);
        view.crack(e.plate, stage, me);
        sound.crack(stage);
        break;
      }
      case "slap":
        sound.impact(view.slap(e.at));
        break;
      case "haul":
        if (e.who !== me.id) break;
        view.haul(e.at, e.caught);
        sound.haul(e.caught);
        if (e.caught) freeze = 0.05;
        break;
      case "roar":
        sound.roar();
        break;
      case "knees":
        sound.roar();
        break;
      case "breath":
        sound.breath(e.part);
        break;
      case "call":
        sound.horn();
        break;
      case "friend":
        if (e.part === "rests") break;
        sound.roar();
        if (e.part === "helps") sound.impact(view.kick(e.at, 60));
        break;
      case "heard":
        // In the opening the bell rings once, and no ring lies around the hunter yet.
        if (world.opening?.isPrelude) break;
        view.heard(e.at, e.loud);
        if (e.fresh && e.loud >= 1) sound.heard();
        break;
      case "enter":
        if (e.who === me.id) descend();
        return;
      case "onward":
        if (e.who === me.id && !ended) void walkOn();
        return;
      case "surf":
        view.surf(e.at);
        sound.impact(0.85);
        break;
      case "swat":
        view.swat(e.at, e.move, e.weight, e.fell, me);
        sound.blow(e.move, true, e.weight, "deep");
        if (e.fell) sound.crack(1);
        break;
      case "wood":
        sound.wood();
        break;
      case "camp":
      case "crush":
        sound.haul(true);
        break;
      case "bell":
        view.ringBell();
        sound.heard(4);
        break;
      case "won":
        sound.rip();
        sound.roar();
        falling = T.fall.time;
        announce(true);
        world.giant.setMood("dead");
        break;
      case "lost":
        pay("lost");
        end(
          e.why === "town" ? "It reached the town" : "The company is gone",
          "hunt again",
          again,
          e.why === "town"
            ? world.map === 2
              ? "Be beside it when it whistles."
              : world.map === 1
                ? "Hook the wheel when it digs its claws in."
                : "Cut both plates off one leg first."
            : "Dodge through the rings on the ground.",
        );
        break;
    }
  }
}

/** Through the wound: the battle outside stops and the country inside begins. */
function enter() {
  announce(false);
  const standing = world.fighters.filter((f) => f.alive).length;
  country.company = Math.max(1, standing + world.reserves);
  goInto(country);
  sound.inside();
  $("town").hidden = true;
}
/** While the giant goes down the screen is empty. Its name comes once the body lies still. */
function announce(isFalling: boolean) {
  document.body.classList.toggle("falling", isFalling);
  $("banner").hidden = true;
  $("banner").querySelector("strong")!.textContent = `${LANDS[world.map]} is down`;
  $("banner").querySelector("p")!.textContent =
    "You go in through the wound. Find its heart, past the guards inside.";
}
/** The small dungeon of the next visit. Each visit has its own. */
const nextDen = (living = spared) =>
  new Hollow(seed + 977 * (visits + 1), 1, 1, living, bodyGood(world.map));
/** Through the split on its back: a small dungeon in the body. */
function descend() {
  if (den?.living !== spared) den = nextDen();
  visits++;
  goInto(den);
  sound.inside(spared);
  $("town").hidden = false;
}
function goInto(place: Inside) {
  hallView?.leave();
  hall = place;
  hallView = ahead.take(place);
  me = place.fighters[0];
  me.rig = outside.rig;
  tape.into(place);
  face(-0.1);
  $("call").hidden = true;
}
/** Look toward the heart, which outside is toward the giant. */
function face(pitch: number) {
  controls.yaw = Math.PI;
  controls.pitch = pitch;
  shown.set(0, 0, -1);
  light = 1;
}
/** Through the portal. The next hunt begins on another shore. */
async function walkOn() {
  light = 1;
  sound.bloom();
  const { round } = town.read();
  const next = () => location.reload();
  if (round.map === LANDS.length - 1)
    end(
      "Every land is free",
      "go home",
      next,
      farewell(round.spared ? [...round.friends, round.map] : round.friends),
    );
  else end("Another shore", "step out", next, `${LANDS[round.map + 1]} walks toward your town.`);
  const error = await town.onward();
  if (!error) return;
  onward = goOut;
  $("spoils").textContent = error;
  $("spoils").hidden = false;
}
/** Back on the shore, where the giant now lies. */
function goOut() {
  tape.out(spared, isFirstTrip);
  hallView?.leave();
  hall = hallView = null;
  // Made ready while the game loaded, when this giant was down already.
  if (!den || den.living !== spared || !ahead.holds(den)) {
    den = nextDen();
    ahead.start(den);
  }
  me = outside;
  if (world.outcome === "calm") world.stepOut(outside);
  else world.rest(spared);
  face(0.16);
  if (isFirstTrip) {
    isFirstTrip = false;
    isFilling = true;
    world.fillPortal();
    // Look at the portal, where they arrive.
    const way = world.portal(new Vector3()).sub(me.pos);
    controls.yaw = Math.atan2(way.x, way.z);
    controls.pitch = 0;
  }
  sound.outside();
  for (const id of ["foe", "mercy", "leave", "town", "call"]) $(id).hidden = true;
}

function reactInside(hall: Inside, view: InsideView) {
  for (const e of hall.events) {
    if ("who" in e && e.who !== me.id) continue;
    switch (e.type) {
      case "strike":
        if (e.hit) drilled.hits++;
        view.strike(e.at, e.hit, e.heavy);
        sound.strike(e.hit);
        if (e.hit) freeze = e.heavy ? 0.07 : 0.03;
        break;
      case "haul":
        view.haul(e.at, e.caught);
        sound.haul(e.caught);
        if (e.caught) freeze = 0.05;
        break;
      case "hook":
        drilled.hooks++;
        sound.hook(e.plate);
        break;
      case "miss":
        sound.throwing();
        break;
      case "warn":
        sound.warn(e.spirit.kind === "guardian");
        break;
      case "loose":
        view.burst(e.at, 30);
        sound.bloom();
        freeze = 0.05;
        break;
      case "flood":
        sound.roar();
        view.rumble(0.5);
        break;
      case "out":
        light = 0.8;
        bring("Back in the daylight");
        break;
      case "gone":
        view.burst(e.at, 26);
        sound.gone();
        break;
      case "rip":
        view.burst(e.at, 34);
        view.rumble(0.8);
        sound.rip();
        freeze = 0.1;
        break;
      case "snap":
        sound.snap();
        break;
      case "hurt":
        drilled.hurts++;
        flash = Math.min(0.8, 0.3 + e.damage / 70);
        sound.hurt();
        break;
      case "bloom":
        sound.bloom();
        break;
      case "groan":
        sound.roar();
        view.rumble(0.45);
        break;
      case "turn":
        view.rumble(0.6);
        sound.impact(0.8);
        break;
      case "breath":
        view.rumble(e.isIn ? 0.25 : 0.6);
        sound.impact(e.isIn ? 0.2 : 0.7);
        break;
      case "give":
        view.burst(e.at, 8);
        sound.impact(0.3);
        break;
      case "land":
        view.land(e.at);
        sound.impact(0.7);
        break;
      case "kneel":
        sound.bloom();
        break;
      case "cut":
        sound.haul(true);
        sound.roar();
        light = 0.35;
        view.rumble(0.8);
        break;
      case "end":
        light = 0.8;
        if (e.choice === "take") {
          sound.rip();
          pay("take");
          end("The heart is yours", "walk out", goOut);
        } else {
          spared = true;
          sound.bloom();
          pay("spare");
          end("You let it live", "walk out", goOut);
        }
        break;
      case "lost":
        if (hall instanceof Hollow) {
          bring("The sea took half");
          break;
        }
        pay("lost");
        end("The company is gone", "hunt again", again);
        break;
    }
  }
}

const list = (goods: Goods) => goodsText(goods) || "nothing";

/** The end of a small dungeon: its goods, and the way back to the body. */
function bring(title: string) {
  const { carried } = hall as Hollow;
  addGoods(spoils, carried);
  isFirstTrip = !watching && town.read().round.phase === "gather";
  if (!watching) void bringHome(town.haul({ ...carried }));
  end(title, isFirstTrip ? "see the portal" : "go back", goOut);
  drawGain(gainText(carried));
}

function hudHollow(hall: Hollow, view: InsideView) {
  const aim = hall.aimAt(view.camera.position, controls.look(from), me.rig.range);
  const gold = aim && /bud|deposit/.test(aim.box.name);
  $("cross").className = aim ? (gold ? "plate" : "stone") : "";
  $("cable").hidden = true;
  scale("health", me.health / 100);
  $("company").textContent = `Carrying: ${list(hall.carried)}`;
  const dry = hall.dry;
  $("town-text").textContent =
    dry > 0 ? `The sea is here in ${Math.ceil(dry)} s` : "The sea is here!";
  scale("distance", dry / 90);
  const way = hall.under(me);
  $("leave").hidden = !way;
  scale("leave-bar", hall.mercy);
  const step = hollowStep(hall, me, world.map);
  if (me.state === "down") step.hint = "They are pulling you out";
  else if (!step.hint && hall.area === 0 && hall.time < 14)
    step.hint = "If you fall in here, half of it is lost";
  show(step, view.camera);
}

/** On the shore, after the hunt. */
function hudCalm() {
  const aim = world.aimAt(view.camera.position, controls.look(from), me.rig.range);
  const way = world.mouth(new Vector3());
  $("cross").className = aim
    ? aim.point.distanceTo(way) < T.body.reach + 3
      ? "plate"
      : "stone"
    : "";
  $("cable").hidden = true;
  scale("health", me.health / 100);
  $("company").textContent = `Carried out: ${list(spoils)}`;
  const step = shoreStep(world, me, spared, home.round.phase);
  // Through the portal already.
  if (ended) Object.assign(step, { goal: "You walk through", hint: "", marks: [] });
  show(step, view.camera);
}

function hudInside(hall: Inside, view: InsideView) {
  const plate = me.hook?.plate;
  const pulling = me.state === "tether" && plate;
  $("cable").hidden = !pulling;
  if (pulling) cable(plate.tear / plate.toughness, "Its dance is tearing it");
  const aim = hall.aimAt(view.camera.position, controls.look(from), me.rig.range);
  const gold = aim && (aim.plate || aim.box.name === "bud");
  $("cross").className = aim ? (gold ? "plate" : "stone") : "";
  scale("health", me.health / 100);
  $("company").textContent = `Company: ${hall.company}`;
  const g = hall.guardian;
  const inReach = Math.hypot(me.pos.x - HEART.x, me.pos.z - HEART.z) < T.inside.heart.reach;
  const met = hall.area === 2 && g.alive && g.mood !== "wait";
  $("foe").hidden = !met;
  if (met) scale("foe-health", g.health / g.full);
  $("mercy").hidden = !(hall.choosing && inReach);
  scale("mercy-bar", hall.mercy);
  const step = insideStep(hall, me, world.map);
  const urgent =
    me.state === "down"
      ? "Another hunter follows you in"
      : hall.area === 1 && hall.street?.isWarning
        ? "The great wheel slips a notch, and the street with it! Run to the lit wall, or hook a lamp"
        : hall.area === 1 && hall.lung?.isWarning
          ? "It breathes out! The glowing folds become walls"
          : hall.area === 1 && hall.lung?.isIn && hall.lung.clock < 1.6
            ? "It breathes in! The wind blows toward the edge"
            : "";
  if (me.dodge > 0 && !wasDodging) drilled.dodges++;
  wasDodging = me.dodge > 0;
  const lesson =
    guardLesson(drilled, hall.area) || streetHint(hall) || lungHint(hall) || saltHint(hall);
  step.hint = urgent || step.hint || lesson;
  show(step, view.camera);
}

/** What was done inside so far, for the hints about it. */
const drilled = { hits: 0, hurts: 0, dodges: 0, hooks: 0 };
let wasDodging = false;

/** Puts a step on the screen: where you are, what to do, and a pointer to it. */
function show(step: Step, camera: Camera) {
  $("where").textContent = step.where;
  $("goal").textContent = say(step.goal);
  $("hint").textContent = say(step.hint);
  point(step.marks, camera);
}
/** Whether a place can be seen, a little away from the edge. */
function isInPicture(at: Vector3, camera: Camera) {
  const p = from.copy(at).applyMatrix4(camera.matrixWorldInverse);
  if (p.z > 0) return false;
  p.applyMatrix4(camera.projectionMatrix);
  return Math.abs(p.x) < 0.9 && Math.abs(p.y) < 0.9;
}
const marks = [...document.querySelectorAll<HTMLElement>(".mark")];
function point(at: Mark[], camera: Camera) {
  for (const [i, el] of marks.entries()) {
    const mark = at[i];
    el.hidden = !mark;
    if (!mark) continue;
    const far = Math.round(mark.at.distanceTo(me.pos));
    const p = from.copy(mark.at).applyMatrix4(camera.matrixWorldInverse);
    const isBehind = p.z > 0;
    p.applyMatrix4(camera.projectionMatrix);
    // Behind you everything is mirrored, and straight behind is neither left nor right.
    let x = isBehind ? -p.x : p.x;
    let y = isBehind ? Math.min(-p.y, -0.3) : p.y;
    // The words under it need room too, which counts on an upright phone.
    const wide = Math.min(0.9, 1 - 110 / innerWidth);
    const over = Math.max(Math.abs(x) / wide, y / 0.6, -y / 0.45);
    const isAway = isBehind || over > 1;
    if (isAway) {
      x /= over || 1;
      y /= over || 1;
    }
    el.classList.toggle("away", isAway);
    el.style.setProperty("--turn", `${Math.atan2(-y * innerHeight, x * innerWidth)}rad`);
    el.style.transform = `translate(${((x + 1) / 2) * innerWidth}px, ${((1 - y) / 2) * innerHeight}px)`;
    el.querySelector("b")!.textContent = `${mark.label} ${far} m`;
  }
}

/** What the houses around you are about to do. */
function streetHint({ street, area }: Inside) {
  if (!street || area !== 1) return "";
  if (me.state === "swing") return "Hang on until the street lies still";
  if (street.isTurning) return "Hold Shift to plant your lance";
  if (street.turns === 0) return "This street is built inside its great wheel. It still turns";
  return street.turns === 1 ? "Who slides into the gutter loses balance. Strike them there" : "";
}

/** What the breath of the giant is about to do. */
function lungHint({ lung, area }: Inside) {
  if (!lung || area !== 1) return "";
  if (me.hook?.box.name === "fish") return "Let go to drop on them";
  if (!lung.isIn) return "The walls stop shots, and you. Wait for the next breath";
  return lung.breaths % 2
    ? "Hook a fish to fly with the wind"
    : "Your third strike throws them. The wind takes them over the edge";
}

/** What the white floor under you is about to do. */
function saltHint({ salt, area, spirits }: Inside) {
  if (!salt || area !== 1) return "";
  const under = salt.at(me.pos.x, me.pos.z);
  if (under && under.giving > 0) return "The salt breaks. Get off it!";
  if (under && under.crack > 0.5) return "Running cracks the salt. Hold Shift to walk softly";
  return spirits.some((s) => s.area === 1 && s.mood === "asleep")
    ? "Your third strike throws them. Cracked salt breaks under them"
    : "";
}

function cable(torn: number, tearing: string, useless = "") {
  const now = !useless && me.taut > 0 && me.taut < T.hook.catchTime;
  $("cable-text").textContent =
    me.strain > 0.72
      ? "Too tight: move toward it or let go"
      : useless || say(now ? "Now! Left mouse" : me.taut > 0 ? tearing : "Haul with left mouse");
  $("cable").className = now ? "now" : "";
  scale("tear", torn);
  scale("strain", me.strain);
}

const again = () => location.reload();
function end(title: string, todo: string, next: () => void, tip = "") {
  ended = true;
  // After the first hunt, won or lost, the village shows what it was for. Nobody has to fill in a name.
  onward = isFirstHunt ? meet : next;
  const isWon = hall instanceof Inside && hall.outcome !== "lost";
  const total = Math.floor(world.time + (hall?.time ?? 0));
  took = isWon ? `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}` : "";
  drawGain([]);
  setTimeout(() => {
    if (tape.isReplay) return;
    started = false;
    controls.rest();
    $("title").textContent = title;
    lead(tip);
    ask(isFirstHunt ? "meet the village" : todo);
    showMenu();
    $("hud").hidden = true;
  }, 2600);
}
/** How long the hunt took, such as "3:02". Empty when it was lost. */
let took = "";
/** What you bring home, and the time it took. */
function drawGain(gains: readonly string[]) {
  const all = [...gains, took].filter(Boolean);
  $("spoils").replaceChildren(
    ...all.flatMap((text) => {
      const part = document.createElement("span");
      part.textContent = text;
      return [part, " "];
    }),
  );
  $("spoils").hidden = !all.length;
}

/** To the village, once it has what the hunt earned. */
async function meet() {
  showMenu();
  $<HTMLButtonElement>("play").disabled = true;
  await paid;
  location.href = "./town.html";
}
/** The menu holds the switch for counting, so a page that hides it has not shown that yet. */
function showMenu() {
  if ($("menu").hidden) shownAt = performance.now();
  ask();
  $("menu").hidden = false;
  numbers.stay();
}
/** When the menu came up. Whoever was still striking then must not click it away unread. */
let shownAt = Number.NEGATIVE_INFINITY;
const REST = 900;
/** A click beside the words counts for the gold button, unless a panel is open. It closes that. */
$("menu").onclick = (e) => {
  if (e.target !== $("menu")) return;
  const open = document.querySelectorAll<HTMLDetailsElement>("#menu details[open]");
  for (const panel of open) panel.open = false;
  const play = $<HTMLButtonElement>("play");
  if (open.length || play.hidden || performance.now() - shownAt < REST) return;
  play.click();
};

let paid: Promise<void> = Promise.resolve();
/** Sends what was earned to the town. What the computer plays earns nothing. */
function pay(ending: Ending) {
  if (watching) return;
  const torn = world.giant.plates.filter((p) => p.broken).length;
  const wood = woodFor(town.read().hunts, world.opening?.logs.held);
  paid = bringHome(town.finish(torn, ending, wood));
}
async function bringHome(sent: ReturnType<typeof town.finish>) {
  const { won, error } = await sent;
  if (won) drawGain(gainText(won));
  if (error) {
    $("spoils").textContent = error;
    $("spoils").hidden = false;
  }
  drawWay();
}

/** The giant walks faster than people think, and then it stands behind them. */
function lostSight(g: Colossus) {
  const to = new Vector3().copy(g.body).sub(me.pos).setY(0);
  const ahead = controls.look(new Vector3()).setY(0).normalize();
  return to.length() > 25 && ahead.dot(to.normalize()) < 0.25;
}
function hud() {
  const g = world.giant;
  $("where").textContent = "";
  point(g.chest.broken ? [{ at: g.chest.box.pos, label: "The way in" }] : [], view.camera);
  const plate = me.hook?.plate;
  const pulling = me.state === "tether" && plate;
  $("cable").hidden = !pulling;
  if (pulling && !g.isDirect)
    cable(
      plate.tear / plate.toughness,
      g instanceof Hushbill ? "Its breath is tearing it" : "Its step is tearing it",
      plate === g.chest && !g.gives
        ? g instanceof Keelpicker
          ? "It only gives when the wheel is down"
          : g instanceof Hushbill
            ? "It only gives when it is out of breath"
            : "It only gives when the giant kneels or shakes"
        : "",
    );
  const eyes = view.camera.position;
  const seen =
    world.aimAt(eyes, sight(from), me.rig.range) ??
    (me.state === "ground" ? null : world.grabAt(eyes, from, me.rig.range));
  const aim =
    g.isDirect && me.state === "climb" && me.on && !watching
      ? (world.aimPast(
          me.on.box,
          eye(me, new Vector3()),
          aimed({ ...idle(), look: from.clone() }).look,
          me.rig.range,
        ) ?? seen)
      : seen;
  $("cross").className = aim ? (aim.plate ? "plate" : "stone") : "";
  scale("health", me.health / 100);
  const standing = world.fighters.filter((f) => f.alive).length;
  $("company").textContent = `Company: ${standing + world.reserves}`;
  const far = Math.max(0, T.field.town - g.body.z);
  $("town-text").textContent = `Town: ${Math.round(far)} m away`;
  scale("distance", 1 - g.progress);
  $("call").className = world.callWait > 0 ? "wait" : "";
  $("call-text").textContent =
    world.callLeft > 0
      ? "They are pulling with you"
      : world.callWait > 0
        ? `Ready in ${Math.ceil(world.callWait)} s`
        : world.nextFriend
          ? `Call ${LANDS[world.nextFriend.map]}`
          : "Call the company";

  const swing = swingHint();
  if (g instanceof Keelpicker || g instanceof Hushbill) {
    const words =
      g instanceof Keelpicker
        ? keelGuide(g, me)
        : (friendGuide(world.friends, g, me) ?? breathGuide(g, me));
    $("goal").textContent = words.goal;
    $("hint").textContent = say(swing || words.hint);
    return;
  }
  if (!(g instanceof Giant)) return;
  const near = world.plateNear(me, sight(from));
  const isNear = !!near;
  plateBar(g, near);
  const loose = g.plates.find((p) => p.kind === "leg" && stageOf(p) === "loose");
  $("goal").textContent = g.chest.broken
    ? "The chest is open. Hook into the light"
    : g.wipeIn !== null && g.threatens(me)
      ? "Its hand comes to wipe you off!"
      : g.low
        ? "It is down! Cut the chest plate"
        : g.bareFor > 0
          ? "Its chest is bare. Cut the plate now!"
          : g.guarding !== null
            ? "Get that hand off, or cut the open half"
            : g.crippled > 0
              ? "Cut off the chest plate, or break the other leg"
              : loose
                ? "That plate is loose. Cut it off!"
                : g.isLate
                  ? "It is close to the town! Cut its leg plates"
                  : "Cut both plates off one leg";
  // Always something to fly to.
  const target = g.chest.broken
    ? null
    : g.low || g.crippled > 0 || g.guarding !== null || g.bareFor > 0
      ? g.chest
      : g.plates
          .filter((p) => p.kind === "leg" && !p.broken)
          .sort(
            (p, q) =>
              q.tear - p.tear || p.box.pos.distanceTo(me.pos) - q.box.pos.distanceTo(me.pos),
          )[0];
  const first = world.opening && !world.opening.isOver ? world.opening : null;
  const logs = first?.isPrelude ? first.logs.held : 0;
  $("wood").hidden = !logs;
  $("wood").lastElementChild!.textContent =
    logs < CAMP.needs ? `${logs}/${CAMP.needs}` : String(logs);
  if (g.bareFor > 0 && near === g.chest && !wasBare) learn("bare");
  wasBare = g.bareFor > 0 && (wasBare || near === g.chest);
  if (target && !isNear && !first)
    point([{ at: target.middle(new Vector3()), label: "Plate" }], view.camera);
  const lit = first && !view.isAway ? wayOf(first, me) : null;
  const isLost = !!lit && !isInPicture(lit, view.camera);
  if (isLost && lit) point([{ at: lit, label: first?.isPrelude ? "Camp" : "Light" }], view.camera);
  hasSlipped ||= wasTethered && me.state === "ground";
  wasTethered = me.state === "tether";
  const hasArrived = isNear && me.state === "climb";
  if (hasArrived && !wasThere) learn("stick");
  wasThere = hasArrived;
  // Leapt off, not thrown off.
  if (wasClimbing && me.state === "air" && me.sinceHurt > 0.5) learn("off");
  wasClimbing = me.state === "climb";
  const isFlying = me.state === "zip" || me.state === "swing";
  if (isFlying && !wasFlying) learn("fly");
  wasFlying = isFlying;
  const hint = huntGuide(g, me, near, lessons, {
    aimed: aim?.plate,
    isBehind: me.state === "ground" && lostSight(g),
    isLost: !!target && !isInPicture(target.middle(new Vector3()), view.camera),
    hasSlipped,
  });
  const pace = Math.hypot(me.vel.x, me.vel.z);
  if (me.state === "ground" && pace > 2 && pace < T.fighter.quiet + 1) crept++;
  const words = first
    ? openingGuide(first, me, near, aim?.plate, isLost, hasSlipped)
    : hint || swing || hearing(g, me, crept > 90);
  $("hint").textContent = say(words);
}
let wasThere = false;
let wasClimbing = false;
let wasFlying = false;
/** Pressed the hook too long for a tap, and let go again without a flight. */
let hasSlipped = false;
let wasTethered = false;
let wasBare = false;
/** The wipe that is coming was meant for you. */
let isWipedAt = false;

/** How far the plate in reach is, the one on the cable, or the one cut last. */
function plateBar(g: Giant, near: Plate | null) {
  const last = me.cut && world.time - me.cut.time < 2 ? me.cut.plate : null;
  const held = me.state === "tether" ? me.hook?.plate : null;
  const plate = near ?? held ?? last;
  $("cable").hidden = !plate || plate.broken;
  if (!plate || plate.broken) return;
  const stage = stageOf(plate);
  const { charge } = me.moves;
  $("cable").className = `staged ${stage}${charge >= 1 ? " now" : ""}${plate.seam ? " seam" : ""}`;
  $("cable-text").textContent =
    me.strain > 0.72
      ? "Too tight: move toward it or let go"
      : plate.seam
        ? "Seam open"
        : plate === g.chest && !g.gives
          ? `${STAGE_NAMES[stage]}, hard while it stands`
          : STAGE_NAMES[stage];
  scale("tear", worn(plate));
  // The thin bar fills with the wind-up of a heavy blow.
  scale("strain", charge || (held ? me.strain : 0));
}

const isHanging = () => me.state === "swing" || (me.state === "tether" && !!me.hook?.hanging);

/** What the cable can do, until you have swung three times. On a plate it makes room for the plate. */
function swingHint() {
  const isSwinging = isHanging();
  if (wasSwinging && !isSwinging && me.airTime > 0.6) swung++;
  wasSwinging = isSwinging;
  if (!isSwinging || swung >= 3) return "";
  // What the giant is about to do matters more than how the cable works.
  const g = world.giant;
  const isBusy =
    ["shake", "roll"].includes(g.mood) ||
    (g instanceof Hushbill && ["hush", "stab"].includes(g.breath));
  if (me.hook?.plate && (me.airTime > 6 || isBusy)) return "";
  const at = me.airTime % 9;
  const isPhone = controls.hands === "thumbs";
  if (at < 3)
    return isPhone
      ? "Push left or right to swing. Let go and you hang still"
      : "Hold A or D to swing. Hands off, and you hang still";
  if (at < 6)
    return isPhone
      ? "Slide your thumb from Hook to Up or Down"
      : "Space takes you up, Shift lets you down";
  return "Let go to fly, then hook again";
}

/** `?manual` draws only when asked, for smooth recordings. */
let manual = query.has("manual");
let next = 0;

/** Where the camera points while the computer plays inside. */
function watchInside(hall: Inside, out: Vector3) {
  const near = hall.spirits
    .filter((s) => s.alive && s.area === hall.area)
    .sort((a, b) => a.pos.distanceTo(me.pos) - b.pos.distanceTo(me.pos))[0];
  const bud = hall.buds.find((b) => b.open && b.area === hall.area);
  // Hanging, the target passes below. Turning after it would spin the picture.
  if (me.state === "swing" && (hall.street || hall.lung) && near) {
    out.set(0, -0.2, -1).normalize();
    return;
  }
  out.copy(hall.choosing ? HEART : (near?.box.pos ?? bud?.box.pos ?? HEART)).sub(me.pos);
  if (!near && !hall.choosing && me.state === "air") out.set(0, -0.1, -1);
  out.normalize();
  if (near) out.setY(-0.14).normalize();
}

/** One step of whichever part of the hunt is being played. */
function advance(computer: boolean) {
  if (falling > 0) {
    falling -= T.step;
    world.step();
    $("banner").hidden = falling > T.fall.time - T.fall.name;
    if (falling <= 0) enter();
    return;
  }
  if (hall && hallView) {
    const own = () => (hall instanceof Hollow ? hollowBot(hall, me) : insideBot(hall!, me));
    controls.keepsTaps = false;
    hall.send(me.id, numbers.hold(computer ? own() : aimed(controls.read(T.step))));
    hall.step();
    sound.step(world, hall, me, hallView.camera.position);
    numbers.step(hall, me);
    reactInside(hall, hallView);
    return;
  }
  const own = () => (world.outcome === "calm" ? calmBot(world, me) : bot(world, me));
  controls.keepsTaps = world.giant.isDirect;
  world.send(me.id, numbers.hold(computer ? own() : aimed(controls.read(T.step))));
  world.step();
  sound.step(world, null, me, view.camera.position);
  numbers.step(world, me);
  react();
  if (world.outcome !== "calm" || hall) return;
  if (!isFilling || world.filled < 1) return;
  isFilling = false;
  nextVisit = 0;
  sound.bloom();
}

function frame(now: number) {
  numbers.begin(now);
  readPad();
  if (!manual) next = requestAnimationFrame(frame);
  if (!manual) view.pace((now - last) / 1000);
  // The first picture can carry a time from before the page was ready.
  const dt = Math.min(0.1, Math.max(0, now - last) / 1000);
  last = now;
  visitTown(now);
  const live = started && (watching || controls.active || ended);
  if (live) {
    if (freeze > 0) freeze -= dt;
    else behind += dt;
    while (behind >= T.step) {
      behind -= T.step;
      tape.advance(advance, watching);
    }
    time += dt;
  } else time += dt * 0.25;
  controls.cable(!hall && isHanging());
  if (watching && !tape.isReplay) {
    // The camera eases toward what the bot looks at.
    const goal = from;
    if (hall) watchInside(hall, goal);
    else if (world.outcome === "calm")
      goal.copy(world.mouth(new Vector3())).sub(me.pos).normalize();
    else watchLook(world, me, goal.copy(shown));
    goal.y = Math.min(goal.y, 0.35);
    shown.lerp(goal.normalize(), 1 - Math.exp(-2.5 * dt)).normalize();
    look.copy(shown);
  } else controls.look(look);
  tape.frame(behind / T.step);
  if (hall && hallView) {
    hallView.draw(hall, me, look, dt, time);
    placeCross();
    if (!$("hud").hidden) {
      if (hall instanceof Hollow) hudHollow(hall, hallView);
      else hudInside(hall, hallView);
    }
  } else if (!begun && world.outcome === "fighting") view.title(world, me, mapIsDown(), dt, time);
  else {
    view.idle = watching ? Number.POSITIVE_INFINITY : controls.idle;
    view.draw(world, me, look, dt, time);
    const left = view.takeTurn();
    if (left) controls.turn(-left.x, -left.y);
    placeCross();
    if (!$("hud").hidden && falling <= 0) {
      if (world.outcome === "calm") hudCalm();
      else hud();
    }
  }
  // The menu already makes the country inside ready, so a fight seldom has to.
  if (!hall) ahead.step();
  $("intro").hidden =
    !!hall || !!world.opening || world.outcome !== "fighting" || world.time > INTRO_TIME;
  document.body.classList.toggle("opening", !hall && view.isAway);
  document.body.classList.toggle("learning", !hall && !!world.opening && !world.opening.isOver);
  $("pause").hidden = !live || watching || ended || falling > 0;
  $("skip").hidden = !live || watching || !world.opening?.isPrelude;
  light = Math.max(0, light - dt * 0.55);
  $("light").style.opacity = String(light);
  flash = Math.max(0, flash - dt * 1.4);
  $("flash").style.opacity = String(flash);
  sound.rush(live ? me.vel.length() : 0);
  sound.strain(me.state === "tether" ? me.strain : 0);
  sound.mood(
    hall
      ? hall instanceof Hollow
        ? "body"
        : "inside"
      : world.portalOpen
        ? "portal"
        : world.outcome === "fighting" && !ended
          ? "hunt"
          : "calm",
  );
  const seen = hallView ?? view;
  sound.picture(world, hall, me, seen.camera.position, live ? seen.footfall : 0, time);
  numbers.end(live);
}

$("play").onclick = () => {
  if (ended) {
    ended = false;
    $("spoils").hidden = true;
    onward();
    if (onward === meet) return;
  }
  // It was on the screen until now, also when the town has not answered yet.
  numbers.stay();
  sound.start();
  setOut();
  controls.lock();
};
/** Anyone who has hunted here can see the opening again, before they set out. */
$("opening").onclick = () => {
  openUp();
  $("play").click();
};
/** The opening goes before this hunt. Any key, click or touch cuts its picture short. */
function openUp() {
  world.playOpening();
  if (!world.opening) return;
  whenLoaded(() =>
    setTimeout(() => {
      for (const type of ["keydown", "pointerdown"])
        window.addEventListener(type, () => view.skip(), { capture: true, once: true });
    }),
  );
}
/** Past the first minute, to the camp that it builds. */
function skipOpening() {
  if ($("skip").hidden) return;
  view.skip();
  world.skipOpening();
  controls.yaw = Math.PI;
}
$("skip").onclick = skipOpening;
window.addEventListener("keydown", (e) => {
  if (e.code === "Enter" && !e.repeat) skipOpening();
});
/** Into the hunt. */
function setOut() {
  if (!begun) {
    const { round, hunts } = town.read();
    isFirstHunt = !isTool && hunts === 0;
    if (round.phase === "hunt") {
      // Who knows the hunt sets out from the camp. Links with a tool keep their own start.
      if (!isTool && !world.opening) world.startAtCamp();
      void town.hunt();
    } else {
      // The giant of this map is down already. Go on where you left off.
      spared = round.spared;
      goOut();
    }
  }
  started = begun = true;
  controls.active = true;
  $("menu").hidden = true;
  $("hud").hidden = false;
}
/**
 * A first visit has no menu to click on. Browsers let a page make sound and hold the mouse only
 * after a key or a click, so the first one does both.
 */
function wake(e: Event) {
  if (e instanceof KeyboardEvent && e.code === "Escape") return;
  for (const type of HANDS) window.removeEventListener(type, wake, true);
  if (!controls.active) return;
  sound.start();
  controls.lock();
}
const HANDS = ["keydown", "mousedown", "pointerup"];
function start() {
  // Who leaves while the game loads was here too.
  numbers.stay();
  if (hasOpening) openUp();
  setOut();
  // Somebody who came from another page of the game has clicked already.
  whenLoaded(() => {
    if (navigator.userActivation?.hasBeenActive) sound.start();
    for (const type of HANDS) window.addEventListener(type, wake, true);
    // Ready while nobody looks: the hunt waits for them.
    if (!manual && document.hidden) pause();
  });
}
const drawMusic = () => {
  $("music").textContent = `M, now ${sound.style}`;
};
drawMusic();
window.addEventListener("keydown", (e) => {
  if (e.code !== "KeyM" || e.repeat) return;
  sound.swap();
  drawMusic();
});
document.addEventListener("pointerlockchange", () => {
  if (!controls.locked) pause();
});
/** Also without a captured mouse: on a phone, with a controller, or where the browser refuses it. */
function pause() {
  if (ended || watching || !started || !$("menu").hidden) return;
  controls.rest();
  $("title").textContent = "Paused";
  lead("");
  ask("go on");
  showMenu();
}
$("pause").onclick = pause;
window.addEventListener("keydown", (e) => {
  if (e.code === "Escape") pause();
});
// Somebody looked at another app or tab. The giant must not walk on the moment they are back.
document.addEventListener("visibilitychange", () => {
  if (document.hidden) pause();
});
/** The controller in the menu: one button for the gold one, and one to stop and go on. */
function readPad() {
  const pressed = controls.padPress();
  nameKeys();
  if (!pressed || watching) return;
  if ($("menu").hidden) {
    if (pressed === "menu") pause();
  } else if (!$("play").hidden && performance.now() - shownAt > REST) $("play").click();
}
// A first visit begins in the game. Links with a seed or a computer player wait for a click.
$("menu").hidden = watching || query.has("opening") || (!isTool && town.isNew);
$("hud").hidden = !watching;
if (query.has("opening") && !tape.isReplay) watching ? openUp() : start();
else if (!isTool && town.isNew) start();
else if (!isTool)
  void town.ready.then(() => {
    if (started) return;
    const state = town.read();
    if (isUntried(state)) start();
    // Another device walked through the portal since this page last saw the town.
    else if (mapOf() !== world.map) location.reload();
    else numbers.stay();
  });
/** Stop the picture, or let it run again. A slow computer cannot take a screenshot while it draws. */
const hold = (still: boolean) => {
  cancelAnimationFrame(next);
  manual = still;
  last = performance.now();
  if (!still) next = requestAnimationFrame(frame);
};
// Lets the automatic check read the state of the fight.
const skip = (seconds: number) => {
  for (let i = 0; i < seconds * 60 && (!ended || tape.isReplay); i++) tape.advance(advance, true);
};
if (query.has("inside")) enter();
else if (!watching && !query.has("manual") && home.round.phase !== "hunt") {
  den = nextDen(home.round.spared);
  ahead.start(den);
} else ahead.start(country);
// Straight to the shore after the hunt, or into the dead body.
if (query.has("body") || query.has("hollow")) goOut();
if (query.has("hollow")) descend();
Object.assign(window, {
  hunt: {
    world,
    view,
    ahead,
    controls,
    hold,
    onward: () => $("play").click(),
    spoils,
    sound,
    skip,
    draw: (ms: number) => frame(last + ms),
    get me() {
      return me;
    },
    get hall() {
      return hall;
    },
  },
});
tape.start(controls, look, advance, enter, descend, goOut, (s, fill) => {
  [spared, isFirstTrip, ended] = [s, fill, false];
});
const game = { query, view, ahead, world, me, controls, sound, hall, hallView, visit: visitTown };
load({ ...game, hasBegun: () => begun, isDown: mapIsDown }, () => {
  if (!manual) last = performance.now();
  next = requestAnimationFrame(frame);
});
