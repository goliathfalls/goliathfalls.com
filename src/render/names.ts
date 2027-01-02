/**
 * Every recording that the game can ask for, in the pack that has it. `Samples` takes only these
 * names, and a build with recordings stops when one of them is missing. A giant's pack is loaded in
 * its own hunt only.
 */
export const SOUNDS = {
  core: [
    ...["arrive", "bite-bronze", "bite-stone", "bloom", "collapse", "counter", "dive-land"],
    ...["dull-clink", "evaded", "fall-water", "falls-loop", "flight-wind-loop", "flood"],
    ...["foot-salt", "foot-stone", "foot-water", "gone", "guard-warn", "guardian-warn"],
    ...["heart-loop", "heavy-bronze", "heavy-hide", "heavy-shell", "hook-throw", "horn", "hurt"],
    ...["inside-giant-loop", "leap", "mend", "pass-cut", "plate-crack", "plate-loose"],
    ...["quick-bronze", "quick-hide", "quick-shell", "rise-cut", "rope-load-loop", "rope-snap"],
    ...["sea-storm-loop", "seam", "step-far", "step-near", "tear-off", "tile-give", "whiff"],
    ...["winch-haul", "windup", "wrench"],
  ],
  breakpalm: [
    ...["bell-heard", "hand-land", "hand-warn", "knees-breakpalm", "roar-breakpalm"],
    ...["salt-hall-loop", "shudder", "stomp-warn"],
  ],
  keelpicker: [
    ...["dig-warn", "knees-keelpicker", "roar-keelpicker", "roll-loop", "roll-warn"],
    ...["street-groan", "street-turn", "street-water-loop"],
  ],
  hushbill: [
    ...["hushbill-gulp", "hushbill-hush", "hushbill-stab", "hushbill-whistle", "knees-hushbill"],
    ...["lung-fold", "lung-in", "lung-out", "roar-hushbill"],
  ],
  town: ["build", "button", "give", "music-town", "town-loop"],
  music: [
    ...["music-approach", "music-fall", "music-fight", "music-heart", "music-inside"],
    ...["music-lost", "music-torn"],
  ],
} as const;
export type Pack = keyof typeof SOUNDS;
export type SoundName = (typeof SOUNDS)[Pack][number];
