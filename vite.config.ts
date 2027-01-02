import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { missingSounds } from "./cdn/packs";

/** The day and the short name of the commit, such as "2027-01-02 a42c944". */
function version() {
  try {
    const args = ["log", "-1", "--format=%cs %h", "--abbrev=7"];
    return execFileSync("git", args, { encoding: "utf8", stdio: "pipe" }).trim() || "unknown";
  } catch {
    return "unknown";
  }
}

/**
 * The one switch for the recorded sounds and the music. Off, the game makes its sounds in code and no
 * recording comes near the build. `RECORDED_SOUND=on bun run build` turns them on, and needs the
 * packs in `assets/sound/`. A pack or a sound that is missing there stops the build.
 */
const RECORDED_SOUND = process.env.RECORDED_SOUND === "on";
if (RECORDED_SOUND) {
  const faults = missingSounds(fileURLToPath(new URL("./assets/sound", import.meta.url)));
  if (faults.length)
    throw new Error(`RECORDED_SOUND=on, but assets/sound is not complete:\n${faults.join("\n")}`);
}
const packs = fileURLToPath(new URL("./src/render/packs-on.ts", import.meta.url));

export default defineConfig({
  // Relative paths, so the exported folder also runs inside an itch.io ZIP. Only the online game
  // names another place: there the files come from the network that is close to every player.
  base: process.env.GAME_FILES ?? "./",
  resolve: { alias: RECORDED_SOUND ? [{ find: /^\.\/packs$/, replacement: packs }] : [] },
  define: { "import.meta.env.VITE_GAME_VERSION": JSON.stringify(version()) },
  build: {
    target: "es2023",
    chunkSizeWarningLimit: 900,
    // Opened from a folder, a browser may refuse to load a font from a file beside the page.
    assetsInlineLimit: (file) => (file.endsWith(".woff2") ? true : undefined),
    rollupOptions: { input: ["index.html", "town.html", "hunter.html"] },
  },
});
