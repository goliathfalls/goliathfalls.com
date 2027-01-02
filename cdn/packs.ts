import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type Pack, SOUNDS } from "../src/render/names";
import { openPack } from "../src/render/samples";

/** A sound may have several recordings, `name-1` and up. What runs all the time has exactly one. */
const isOne = (name: string) => name.endsWith("-loop") || name.startsWith("music-");

/** What the game can ask for and the packs in this folder do not have, one line for each pack. */
export function missingSounds(folder: string, sounds: Record<string, readonly string[]> = SOUNDS) {
  const faults: string[] = [];
  for (const [pack, names] of Object.entries(sounds) as [Pack, readonly string[]][]) {
    const path = join(folder, `${pack}.pack`);
    if (!existsSync(path)) {
      faults.push(`${pack}.pack is missing`);
      continue;
    }
    try {
      const { index, bytes } = openPack(new Uint8Array(readFileSync(path)));
      const there = new Set<string>();
      for (const [name, [start, length]] of Object.entries(index)) {
        if (!length || start + length > bytes.length) continue;
        there.add(name);
        const kind = name.replace(/-\d+$/, "");
        if (!isOne(kind)) there.add(kind);
      }
      const lost = names.filter((name) => !there.has(name));
      if (lost.length) faults.push(`${pack}.pack has no ${lost.join(", ")}`);
    } catch {
      faults.push(`${pack}.pack is broken`);
    }
  }
  return faults;
}
