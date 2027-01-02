import { BUILDINGS } from "./sim/town";

/** What the player has in their hands. Every hint names its keys or buttons. */
export type Hands = "keys" | "thumbs" | "pad";

/** The same hint for thumbs: the names on the buttons instead of keys and mouse. */
export const forThumbs = (hint: string) =>
  hint
    .replace(/\bHold Shift\b/g, "Keep a thumb on Hold on")
    .replace(/\bhold Shift\b/g, "keep a thumb on Hold on")
    .replace(/[Ll]eft mouse/g, "Strike")
    .replace(/[Rr]ight mouse/g, "Hook")
    .replace(/\bSpace\b/g, "Leap")
    .replace(/\bShift\b/g, "Hold on")
    .replace("W to move", "Push the left side to move")
    .replace("Move the mouse", "Drag the right side");

/** The buttons by their place on the controller, as its maker calls them. */
const PADS = {
  other: { strike: "X", hook: "RT", leap: "A", hold: "LT", call: "Y" },
  sony: { strike: "Square", hook: "R2", leap: "Cross", hold: "L2", call: "Triangle" },
};
const padOf = (id: string) => (/sony|dualsense|dualshock|054c/i.test(id) ? PADS.sony : PADS.other);
const forPad = (hint: string, id: string) => {
  const pad = padOf(id);
  return hint
    .replace(/[Ll]eft mouse/g, pad.strike)
    .replace(/[Rr]ight mouse/g, pad.hook)
    .replace(/\bSpace\b/g, pad.leap)
    .replace(/\bShift\b/g, pad.hold)
    .replace(/^Q$/, pad.call)
    .replace("W to move", "Left stick to move")
    .replace("Move the mouse", "Right stick")
    .replace("Hold A or D", "Hold the left stick to one side");
};
/** A hint as this player needs it. `pad` is the name that the controller gives itself. */
export const sayFor = (hands: Hands, hint: string, pad = "") =>
  hands === "thumbs" ? forThumbs(hint) : hands === "pad" ? forPad(hint, pad) : hint;
/** What the gold button asks for, such as "Click to hunt". */
export const pressTo = (hands: Hands, what: string, pad = "") =>
  `${hands === "thumbs" ? "Tap" : hands === "pad" ? `Press ${padOf(pad).leap}` : "Click"} to ${what}`;

/** Who walks toward you, in the first seconds of a hunt. In the order of `LANDS`. */
export const INTROS = [
  "Blind, knuckle-walking, crusted in salt. Walk softly, fly in on your hook, and cut the plates free.",
  "A wild pier-eater. Hook its wheel as it braces, and lead its rolls over the piers.",
  "A wild stilt-wader ruled by fifteen beats. Hold fast on the gulp, and move on the hush.",
] as const;
/** Seconds of the hunt in which the introduction stays. */
export const INTRO_TIME = 10;

/** What people in the town say, with the building or the work they stand for. */
export const TALK: readonly { who: string; at: string; says: string }[] = [
  {
    who: "Maren Cole",
    at: BUILDINGS.forge.name,
    says: "A snapped cable killed my brother. Bring me bronze plates and I will give you wire that holds.",
  },
  {
    who: "Halen Reed",
    at: BUILDINGS.bell.name,
    says: "Every bunk in the longhouse is someone who lost a shore to a giant. Keep the bell tower tall.",
  },
  {
    who: "Tamsin of Brinecut",
    at: BUILDINGS.quarry.name,
    says: "Breakpalm is blind and hunts by sound. Walk softly on wet sand, or fly where it cannot hear.",
  },
  {
    who: "Daro Vance",
    at: BUILDINGS.longhouse.name,
    says: "Cut or spare, whoever reaches the heart carries that weight. Nobody here judges from the quay.",
  },
  {
    who: "Kess Ward",
    at: "Tide-Runner",
    says: "The hollow pays well if you leave ten seconds early. Let the water catch you and the sea takes half.",
  },
  {
    who: "Orin Pike",
    at: BUILDINGS.sawmill.name,
    says: "Keelpicker tears up piers and wears them as armour. Lead its rolls over the piers to smash them first.",
  },
  {
    who: "Sera Lind",
    at: "Cable-Braider",
    says: "Ease toward the plate when the line sings too high. A snapped cable tears no bronze.",
  },
  {
    who: "Bram Hollow",
    at: BUILDINGS.store.name,
    says: "Timber and stone grow while you sleep. Bronze only walks out of the surf.",
  },
  {
    who: "Nera Sluice",
    at: "Waterworks",
    says: "Count fifteen beats on Hushbill's flats: whistle, three gulps, hush, stab, then three steps.",
  },
  {
    who: "Jory Flint",
    at: "Scout",
    says: "Let a giant's arm fling you off the cable. Blind Breakpalm cannot hear anyone who flies.",
  },
];
