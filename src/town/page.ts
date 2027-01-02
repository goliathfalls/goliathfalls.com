import { openNumbers } from "../numbers/open";
import { TownScene } from "../render/town-scene";
import { openTownSound } from "../render/town-sound";
import { COST_GOODS, GOOD_NAMES, GOODS, type Good } from "../sim/goods";
import { isFromGiants } from "../sim/monsters";
import { goal, isDone, LANDS } from "../sim/round";
import {
  BUILDING_IDS,
  BUILDINGS,
  type BuildingId,
  buildSeconds,
  capacity,
  income,
  MAX_LEVEL,
  planned,
  price,
  refusal,
  type Town,
} from "../sim/town";
import { TALK } from "../words";
import { make, pips, write } from "./dom";
import { bulkText, canGive, clock, nextStep, together } from "./goods";
import { openTown } from "./store";

const $ = <E extends HTMLElement>(id: string) => document.getElementById(id) as E;
const store = openTown();
openNumbers(store, true);

const sound = openTownSound();
if (sound) {
  const button = $("music");
  const say = () => write(button, sound.isPlaying ? "Music is on" : "Music is off");
  button.hidden = false;
  button.onclick = () => {
    sound.swap();
    say();
  };
  say();
  document.addEventListener("click", (e) => {
    void sound.start();
    if (e.target instanceof Element && e.target.closest("button")) sound.play("button");
  });
}

const title = (g: Good) => GOOD_NAMES[g][0].toUpperCase() + GOOD_NAMES[g].slice(1);
const goods = GOODS.map((g) => {
  const row = make("div");
  const amount = make("span");
  const rate = make("small");
  const value = make("dd");
  value.append(amount, rate);
  row.append(make("dt", "", title(g)), value);
  $("goods").append(row);
  return { g, row, amount, rate };
});

const cards = BUILDING_IDS.map((id) => {
  const b = BUILDINGS[id];
  const card = make("article");
  const head = make("header");
  const level = pips(MAX_LEVEL);
  head.append(make("h2", "", b.name), level.row);
  const gives = make("p", "gives");
  const cost = make("p", "cost");
  const costs = [...COST_GOODS, "time"].map(() => cost.appendChild(make("span")));
  const button = make("button") as HTMLButtonElement;
  button.type = "button";
  button.onclick = () => order(id, button);
  card.append(head, make("p", "", b.about), gives, cost, button);
  $("buildings").append(card);
  return { id, level, gives, costs, button };
});

const needs = COST_GOODS.map((g) => {
  const row = make("div");
  const bar = make("div", "bar");
  const fill = make("i");
  bar.append(fill);
  const text = make("dd");
  row.append(make("dt", "", title(g)), text, bar);
  $("needs").append(row);
  return { g, text, fill };
});
$("give").onclick = async () => {
  const error = await store.give();
  write($("status"), error);
  if (!error) sound?.play("give");
  draw();
};
/** The building that the next step asks for, ordered without looking for its card. */
const next = $<HTMLButtonElement>("next");
let asked: BuildingId | undefined;
next.onclick = () => {
  if (asked) void order(asked, next);
};
function drawWay(town: Town) {
  const { phase, map, given } = town.round;
  const step = nextStep(town);
  write(document.querySelector<HTMLElement>("#bar .button")!, step.go);
  asked = step.build;
  next.hidden = !asked;
  if (asked) {
    next.disabled = waiting.has(asked);
    write(next, `Build the ${BUILDINGS[asked].name.toLowerCase()}`);
  }
  const done = isDone(town.round);
  write($("way-title"), done ? "Every land is free" : `Map ${map + 1}`);
  // It may have gone down before giants gave anything in bulk, so this does not say that it did.
  const giant = phase === "hunt" ? LANDS[map] : `A fallen ${LANDS[map]}`;
  const bulk = `${giant} gives ${bulkText(map)}${phase === "hunt" ? " when it goes down" : ""}.`;
  write($("way-text"), done || town.hunts < 2 ? step.text : `${step.text} ${bulk}`);
  const mates = phase === "gather" ? store.mates() : [];
  $("mates").hidden = !mates.length;
  write($("mates"), together(mates));
  $("needs").hidden = $("give").hidden = phase !== "gather";
  const whole = goal(town.round);
  for (const { g, text, fill } of needs) {
    // When someone leaves, the goal shrinks and there can be more than it needs.
    const there = Math.min(given[g], whole[g]);
    write(text, `${there} of ${whole[g]}`);
    fill.style.transform = `scaleX(${there / whole[g]})`;
  }
  ($("give") as HTMLButtonElement).disabled = !canGive(town.round, town.goods);
}

const talk = TALK.map(({ who, at, says }) => {
  const figure = make("figure");
  figure.append(
    make("blockquote", "", `\u201c${says}\u201d`),
    make("figcaption", "", `${who}, ${at}`),
  );
  $("talk").append(figure);
  return figure;
});
let speaker = Math.floor(Math.random() * talk.length);
talk[speaker].className = "on";
setInterval(() => {
  // Nobody is interrupted while you point at the words.
  if ($("talk").matches(":hover")) return;
  talk[speaker].className = "";
  speaker = (speaker + 1) % talk.length;
  talk[speaker].className = "on";
}, 15_000);

const waiting = new Set<BuildingId>();
async function order(id: BuildingId, button: HTMLButtonElement) {
  waiting.add(id);
  button.disabled = true;
  const error = await store.build(id);
  write($("status"), error);
  if (!error) sound?.play("build");
  waiting.delete(id);
  draw();
}

function drawCards(town: Town) {
  for (const { id, level, gives, costs, button } of cards) {
    const now = town.levels[id];
    const next = planned(town, id);
    const full = next >= MAX_LEVEL;
    level.show(now);
    const b = BUILDINGS[id];
    write(gives, full ? b.gives(MAX_LEVEL) : `Level ${next + 1}: ${b.gives(next + 1)}`);
    const cost = price(id, next);
    for (const [i, g] of COST_GOODS.entries()) {
      costs[i].hidden = full || !cost[g];
      costs[i].className = town.goods[g] < cost[g] ? "short" : "";
      write(costs[i], `${cost[g]} ${g}`);
    }
    costs[COST_GOODS.length].hidden = full;
    write(costs[COST_GOODS.length], clock(buildSeconds(id, next)));
    const why = refusal(town, id);
    button.disabled = !!why || waiting.has(id);
    write(button, why || (next ? `Build level ${next + 1}` : "Build"));
    button.setAttribute("aria-label", `${b.name}: ${button.textContent}`);
  }
}

function drawQueue(town: Town) {
  const list = $("queue");
  while (list.children.length > town.queue.length) list.lastElementChild!.remove();
  for (const [i, job] of town.queue.entries()) {
    let row = list.children[i] as HTMLElement | undefined;
    if (!row) {
      row = make("li");
      const bar = make("div", "bar");
      bar.append(make("i"));
      row.append(make("b"), make("span"), bar);
      list.append(row);
    }
    const [name, left, bar] = row.children as unknown as HTMLElement[];
    write(name, BUILDINGS[job.id].name);
    write(left, i ? "Next" : clock((job.ends - town.at) / 1000));
    const done = (town.at - job.starts) / (job.ends - job.starts);
    (bar.firstElementChild as HTMLElement).style.transform =
      `scaleX(${Math.min(1, Math.max(0, done))})`;
  }
}

let scene: TownScene | null = null;
try {
  scene = new TownScene($<HTMLCanvasElement>("view"));
} catch {
  // Building works without 3D. Only the picture is missing.
  $("view").hidden = true;
}

function draw() {
  const town = store.read();
  write($("title"), town.hunter ? `${town.hunter.name}'s town` : "Your town");
  const cap = capacity(town);
  const more = income(town);
  for (const { g, row, amount, rate } of goods) {
    const fromGiants = isFromGiants(g);
    // Nothing tells of a good before there is a way to get it.
    row.hidden = !more[g] && !fromGiants && !town.ever[g];
    write(amount, String(Math.floor(town.goods[g])));
    write(
      rate,
      !more[g]
        ? fromGiants
          ? "from giants"
          : "from the hunt"
        : town.goods[g] >= cap
          ? "store is full"
          : `+${more[g].toFixed(1)}/s`,
    );
  }
  drawWay(town);
  drawCards(town);
  drawQueue(town);
  scene?.sync(town);
}
setInterval(draw, 250);
draw();

if (store.online) {
  $("device").hidden = false;
  $("copy").onclick = async () => {
    const link = store.link();
    try {
      await navigator.clipboard.writeText(link);
      write($("copy"), "Copied");
    } catch {
      prompt("Your link", link);
    }
  };
  const meet = async () => {
    if (document.hidden) return setTimeout(meet, 4000);
    const towns = await store.neighbours();
    setTimeout(meet, towns ? 20_000 : 4000);
    // No answer says nothing about the other towns, so the list stays as it was.
    if (!towns) return;
    $("shore").hidden = !towns.length;
    $("towns").replaceChildren(
      ...towns.map((t) => {
        const row = make("li");
        const levels = Object.values(t.levels).reduce((a, b) => a + b, 0);
        row.append(
          make("b", "", t.name),
          make("span", "", `${levels} levels built, ${t.taken} hearts taken, ${t.spared} spared`),
        );
        return row;
      }),
    );
  };
  void store.ready.then(meet);
}
