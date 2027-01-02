import { COST_GOODS, type Cost, GOOD_NAMES, GOODS, type Goods } from "../sim/goods";
import { bulkOf, goal, isDone, LANDS, type Round } from "../sim/round";
import { BUILDING_IDS, BUILDINGS, type BuildingId, planned, refusal, type Town } from "../sim/town";

/** Buildings that help in the very next hunt, the best first. */
const FIRST: readonly BuildingId[] = ["longhouse", "forge", "bell", "sawmill", "quarry", "store"];

/**
 * The one thing to do next, with the reason, and what the button to the game says. `build` is the
 * building that the text asks for.
 */
export function nextStep(t: Town): { text: string; go: string; build?: BuildingId } {
  const { round } = t;
  if (isDone(round)) return { text: DONE, go: "Go to the hunt" };
  const giant = LANDS[round.map];
  const next = LANDS[round.map + 1];
  const shore = "Go to the shore";
  if (round.phase === "gather")
    return {
      text: `${giant} lies on the shore. Go into its body once to open the portal${next ? ` to ${next}` : ""}. Or give these goods.`,
      go: shore,
    };
  if (round.phase === "portal")
    return {
      text: `The portal on the shore is open. ${next ? `${next} waits behind it.` : "Walk through it."}`,
      go: shore,
    };
  const first =
    t.hunts && BUILDING_IDS.every((id) => !planned(t, id)) && FIRST.find((id) => !refusal(t, id));
  const { name, gives } = BUILDINGS[first || "longhouse"];
  return {
    text: first
      ? `Build the ${name.toLowerCase()} first: ${gives(1).toLowerCase()}. Then hunt ${giant}.`
      : `${giant} walks toward your town. Bring it down.`,
    go: "Go to the hunt",
    build: first || undefined,
  };
}

/** After the last land. */
export const DONE =
  "You have been through every land. Begin again at the first one, with the town you built.";

/** True when something in stock is still needed. */
export const canGive = ({ phase, ...round }: Round, stock: Cost) =>
  phase === "gather" &&
  COST_GOODS.some((g) => stock[g] >= 1 && round.given[g] < goal({ phase, ...round })[g]);

/** "250 timber, 250 stone and 150 bronze", without what is zero. */
export function goodsText(goods: Partial<Goods>) {
  const parts = GOODS.filter((g) => (goods[g] ?? 0) > 0).map(
    (g) => `${Math.floor(goods[g] ?? 0)} ${GOOD_NAMES[g]}`,
  );
  const last = parts.pop() ?? "";
  return parts.length ? `${parts.join(", ")} and ${last}` : last;
}
/** "+400 stone" and "+30 bronze", without what is zero. */
export const gainText = (goods: Partial<Goods>) =>
  GOODS.filter((g) => (goods[g] ?? 0) >= 1).map(
    (g) => `+${Math.floor(goods[g] ?? 0)} ${GOOD_NAMES[g]}`,
  );
/** What the giant of this map gives in bulk. */
export const bulkText = (map: number) => goodsText(bulkOf(map));

/** Who fills this goal with you. */
export const together = (mates: readonly string[]) =>
  mates.length > 3
    ? `You gather with ${mates.slice(0, 2).join(", ")} and ${mates.length - 2} others. Everyone fills the same goal.`
    : `You gather with ${mates.join(", ").replace(/, ([^,]*)$/, " and $1")}. Everyone fills the same goal.`;

export function clock(seconds: number) {
  const s = Math.max(0, Math.ceil(seconds));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`;
}
