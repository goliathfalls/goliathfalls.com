import { openNumbers } from "../numbers/open";
import { HunterScene } from "../render/hunter-scene";
import { MAX_PART, PART_IDS, PARTS, partPrice } from "../sim/gear";
import { COST_GOODS } from "../sim/goods";
import { DYES, type Dye, partRefusal } from "../sim/town";
import { CUTTERS } from "../sim/weapons";
import { make, pips, write } from "../town/dom";
import { openTown } from "../town/store";

const $ = <E extends HTMLElement>(id: string) => document.getElementById(id) as E;
const store = openTown();
openNumbers(store);
const name = $<HTMLInputElement>("name");
const go = $<HTMLButtonElement>("go");

let scene: HunterScene | null = null;
try {
  scene = new HunterScene($<HTMLCanvasElement>("view"));
} catch {
  $("status").textContent = "This browser could not start 3D graphics, which the hunt needs.";
}

const dyes = (Object.keys(DYES) as Dye[]).map((dye) => {
  const label = document.createElement("label");
  const input = document.createElement("input");
  input.type = "radio";
  input.name = "dye";
  input.value = dye;
  input.style.background = DYES[dye];
  input.onchange = () => scene?.dye(DYES[dye]);
  label.append(input, dye[0].toUpperCase() + dye.slice(1));
  $("dyes").append(label);
  return input;
});
function choose(dye: Dye) {
  for (const input of dyes) input.checked = input.value === dye;
  scene?.dye(DYES[dye]);
}
choose("storm");

const weapons = [0, 1].map(() => {
  const slot = make("li");
  const title = make("b");
  const about = make("span");
  slot.append(title, about);
  $("weapons").append(slot);
  return { slot, title, about };
});
const parts = PART_IDS.map((id) => {
  const row = make("li");
  const head = make("header");
  const level = pips(MAX_PART);
  head.append(make("b", "", PARTS[id].name), level.row);
  const gives = make("span");
  const cost = make("p", "cost");
  cost.style.margin = "0";
  const costs = COST_GOODS.map(() => cost.appendChild(make("span")));
  const button = make("button") as HTMLButtonElement;
  button.type = "button";
  const part = { id, level, gives, cost, costs, button, busy: false };
  button.onclick = async () => {
    part.busy = button.disabled = true;
    write($("status"), await store.improve(id));
    part.busy = false;
    drawGear();
  };
  row.append(head, gives, cost, button);
  $("parts").append(row);
  return part;
});

/** What this hunter carries, and what each part of the hook in hand costs to improve. */
function drawGear() {
  const town = store.read();
  $("gear").hidden = !town.hunter && !town.hunts;
  for (const [i, { slot, title, about }] of weapons.entries()) {
    const weapon = town.gear.weapons[i];
    slot.className = weapon ? "" : "empty";
    write(title, weapon ? CUTTERS[weapon.id].name : "Empty");
    write(about, weapon ? CUTTERS[weapon.id].about : "Room for a second weapon");
  }
  write(
    $("purse"),
    `You have ${COST_GOODS.map((g) => `${Math.floor(town.goods[g])} ${g}`).join(", ")}`,
  );
  const { hook } = town.gear;
  for (const { id, level, gives, cost, costs, button, busy } of parts) {
    const now = hook[id];
    const full = now >= MAX_PART;
    level.show(now);
    write(gives, full ? PARTS[id].gives(now) : `Level ${now + 1}: ${PARTS[id].gives(now + 1)}`);
    cost.hidden = full;
    const price = partPrice(now);
    for (const [i, g] of COST_GOODS.entries()) {
      costs[i].className = town.goods[g] < price[g] ? "short" : "";
      write(costs[i], `${price[g]} ${g}`);
    }
    const why = partRefusal(town, id);
    button.disabled = !!why || busy;
    write(button, why || "Improve");
    button.setAttribute("aria-label", `${PARTS[id].name}: ${button.textContent}`);
  }
}
setInterval(drawGear, 500);

let touched = false;
$("menu").addEventListener("input", () => {
  touched = true;
});
void store.ready.then(() => {
  const { hunter, hunts } = store.read();
  drawGear();
  if (!hunter && hunts > 0) {
    write($("title"), "Your hunter");
    write($("lead"), "Choose a name and a coat.");
    go.textContent = "Save and go back";
  }
  if (!hunter) return;
  document.body.className = "known";
  write($("title"), hunter.name);
  if (touched) return;
  name.value = hunter.name;
  choose(hunter.dye);
  go.textContent = "Save and go back";
});

$<HTMLFormElement>("menu").onsubmit = async (e) => {
  e.preventDefault();
  go.disabled = true;
  const why = await store.hunter(name.value, dyes.find((d) => d.checked)!.value);
  go.disabled = false;
  $("status").textContent = why;
  if (!why) location.href = "./index.html";
};
