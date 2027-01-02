import { PACKS } from "./packs";
import { Shelf } from "./samples";

const NAMES = ["breakpalm", "keelpicker", "hushbill"];
/** What has to be there before the first blow, each with its share of the work, and what can follow. */
const needed = (map: number): [name: string, share: number][] => [
  ["core", 0.6],
  [NAMES[map], 0.15],
  ["town", 0.25],
];
const LATER = "music";

/** Do all recordings of this hunt belong to this build? */
export const hasRecordings = (map: number) =>
  [...needed(map).map(([name]) => name), LATER].every((name) => PACKS[name]);
export const townPack = () => PACKS.town;

/** Every recording that is ready to play. */
export const shelf = new Shelf();

type Report = (share: number) => void;
const reports = new Set<Report>();
let share = 0;
let loading: Promise<boolean> | undefined;
let music: Promise<boolean> | undefined;
/** After `loadSounds`: whether the music came too. */
export const hasMusic = async () => !!(await music);

/**
 * For a loading screen: gets and prepares everything that can be heard in the first fight, and
 * reports how much of it is done, from 0 to 1. The music follows by itself. It may be called more
 * than once and never fails: `false` means that the game makes its sounds in code.
 */
export function loadSounds(map: number, report?: Report): Promise<boolean> {
  if (!hasRecordings(map)) {
    report?.(1);
    return Promise.resolve(false);
  }
  if (report) {
    reports.add(report);
    report(share);
  }
  loading ??= load(map).finally(() => {
    share = 1;
    for (const tell of reports) tell(1);
    reports.clear();
  });
  return loading;
}

async function load(map: number) {
  let done = 0;
  try {
    for (const [name, part] of needed(map)) {
      await shelf.load(name, PACKS[name]!, (k) => {
        share = done + part * k;
        for (const tell of reports) tell(share);
      });
      done += part;
    }
  } catch {
    return false;
  }
  music = shelf.load(LATER, PACKS[LATER]!).then(
    () => true,
    () => false,
  );
  return true;
}
