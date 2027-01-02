import { load, save } from "../town/save";
import { shelf, townPack } from "./recordings";
import { Samples } from "./samples";

const KEPT = "music";
const MUSIC = 0.55;

/** What is heard on the town's page. */
class TownSound {
  /** The same choice as in the hunt. */
  isPlaying = load(KEPT) !== "off";
  private samples: Samples | null = null;

  constructor(private address: string) {}

  /** Call it from a click: a browser allows sound only then. */
  async start() {
    if (this.samples) return;
    const ctx = new AudioContext();
    const out = ctx.createGain();
    out.gain.value = 0.8;
    out.connect(ctx.destination);
    const samples = new Samples(ctx, out, shelf);
    this.samples = samples;
    this.loud();
    try {
      await shelf.load("town", this.address);
    } catch {
      // The town stays silent, as it is without recordings.
      return;
    }
    samples.loop("town-loop", 1, 1);
    samples.music("town");
  }
  play(what: "button" | "build" | "give") {
    this.samples?.play(what);
  }
  swap() {
    this.isPlaying = !this.isPlaying;
    save(KEPT, this.isPlaying ? "voices" : "off");
    this.loud();
  }
  private loud() {
    this.samples?.loud(this.isPlaying ? MUSIC : 0);
  }
}

/** Without recordings the town is silent. */
export const openTownSound = () => {
  const address = townPack();
  return address ? new TownSound(address) : null;
};
