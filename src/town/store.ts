import type { PartId } from "../sim/gear";
import type { Goods } from "../sim/goods";
import type { Felled } from "../sim/monsters";
import {
  type BuildingId,
  bringHaul,
  build,
  type Ending,
  finishHunt,
  giveAll,
  improve,
  mendTown,
  newTown,
  readTown,
  setHunter,
  setOut,
  settle,
  type Town,
  walkOn,
} from "../sim/town";
import { load, save } from "./save";

export interface Neighbour {
  id: number;
  name: string;
  levels: Town["levels"];
  hunts: number;
  taken: number;
  spared: number;
}
interface Answer {
  town?: Town;
  won?: Goods;
  error?: string;
  key?: string;
  /** Who gathers for the same portal now. */
  mates?: string[];
  now?: number;
}

/**
 * The one way in which pages read and change the town. All changes return an empty string, or the
 * reason they were refused.
 */
export interface TownStore {
  readonly online: boolean;
  /** True when this browser knew no town as the page opened. Then nobody has to wait for an answer. */
  readonly isNew: boolean;
  /** Settles once the first answer is in, or once it is clear that none will come. */
  readonly ready: Promise<unknown>;
  /** The town as it is this second. */
  read(): Town;
  build(id: BuildingId): Promise<string>;
  hunter(name: string, dye: string): Promise<string>;
  /** Improves one part of the hook in hand. */
  improve(id: PartId): Promise<string>;
  hunt(): Promise<string>;
  /** `felled`: how many small monsters of which kind fell. What they give is worked out from that. */
  finish(plates: number, ending: Ending, felled?: Felled): Promise<{ won?: Goods; error: string }>;
  /** Goods carried out of the giant's body. */
  haul(goods: Goods): Promise<{ won?: Goods; error: string }>;
  /** Gives the portal what it still needs, as far as the stock goes. */
  give(): Promise<string>;
  /** Walks through the open portal to the next map. */
  onward(): Promise<string>;
  /** Opens this town on another device. Empty while the town lives only in this browser. */
  link(): string;
  /** Undefined when the server did not answer. */
  neighbours(): Promise<Neighbour[] | undefined>;
  /** The names of the others who gather for the same portal now. */
  mates(): readonly string[];
}

const TOWN = "town";
const KEY = "town-key";

/** The town lives in this browser. Nothing leaves the computer. */
class LocalTown implements TownStore {
  readonly online = false;
  readonly isNew = !load(TOWN);
  readonly ready = Promise.resolve();
  /** Always reads the save, because the town page and the hunt may be open side by side. */
  read() {
    const now = Date.now();
    return settle(readTown(load(TOWN)) ?? newTown(now), now);
  }
  private change<R>(how: (town: Town) => R): R {
    const town = this.read();
    const result = how(town);
    save(TOWN, JSON.stringify(town));
    return result;
  }
  async build(id: BuildingId) {
    return this.change((t) => build(t, id, Date.now()));
  }
  async hunter(name: string, dye: string) {
    return this.change((t) => setHunter(t, name, dye));
  }
  async improve(id: PartId) {
    return this.change((t) => improve(t, id, Date.now()));
  }
  async hunt() {
    return this.change((t) => setOut(t, Date.now()));
  }
  async finish(plates: number, ending: Ending, felled: Felled = {}) {
    const won = this.change((t) => finishHunt(t, plates, ending, Date.now(), felled));
    return { won, error: "" };
  }
  async haul(goods: Goods) {
    return { won: this.change((t) => bringHaul(t, goods, Date.now())), error: "" };
  }
  async give() {
    return this.change((t) => giveAll(t, Date.now()).error);
  }
  async onward() {
    return this.change((t) => walkOn(t, Date.now()));
  }
  link() {
    return "";
  }
  async neighbours() {
    return [];
  }
  mates() {
    return [];
  }
}

const SWITCH = "Open the town from this link? It replaces the town on this device.";
const LOST = "No connection to the town. Trying again";
/** How long a page waits before it asks for the town again. Only where people gather do others
 * change what it shows. */
const wait = (town: Town) => (town.round.phase === "hunt" ? 15_000 : 4_000);

/** The town lives on a server. The browser keeps the last answer and lets time pass in it. */
class OnlineTown implements TownStore {
  readonly online = true;
  readonly isNew: boolean;
  readonly ready: Promise<unknown>;
  private town: Town;
  private key: string;
  private others: string[] = [];
  /** Server clock minus this computer's clock. */
  private ahead = 0;
  /** Requests go out one after another, so an old answer never replaces a newer one. */
  private line: Promise<unknown> = Promise.resolve();
  private next?: ReturnType<typeof setTimeout>;
  /** The number of the hunt under way, or 0. */
  private hunting = 0;

  constructor(private readonly server: string) {
    const invited = new URLSearchParams(location.hash.slice(1)).get("town");
    const own = load(KEY);
    if (invited) {
      // Without this question, a link from someone else could make you lose your own town.
      if (!own || own === invited || confirm(`${SWITCH} Copy its link first to keep it.`)) {
        save(KEY, invited);
        if (own !== invited) save(TOWN, "");
      }
      // Keep the key out of the address bar, the history and screenshots.
      history.replaceState(null, "", location.pathname + location.search);
    }
    this.key = load(KEY) ?? "";
    this.isNew = !this.key;
    this.town = readTown(load(TOWN)) ?? newTown(Date.now());
    this.ready = this.ask("town");
    this.askLater();
    document.addEventListener("visibilitychange", () => document.hidden || this.ask("town"));
  }

  /** Counts from the last answer. */
  private askLater() {
    clearTimeout(this.next);
    this.next = setTimeout(() => {
      if (!document.hidden) this.ask("town");
      this.askLater();
    }, wait(this.town));
  }

  read() {
    return settle(structuredClone(this.town), Date.now() + this.ahead);
  }

  private async post(action: string, body: unknown): Promise<Answer & { status: number }> {
    const r = await fetch(`${this.server}/api/${action}`, {
      method: "POST",
      headers: this.key ? { authorization: `Bearer ${this.key}` } : {},
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    return { status: r.status, ...((await r.json()) as Answer) };
  }

  private ask(action: string, body: unknown = {}): Promise<Answer> {
    const next = this.line.then(async () => {
      try {
        if (!this.key) this.accept(await this.post("new", {}));
        const answer = await this.post(action, body);
        this.accept(answer);
        return answer;
      } catch {
        return { error: LOST };
      }
    });
    this.line = next;
    return next;
  }

  private accept({ key, town, mates, now }: Answer) {
    if (key) {
      this.key = key;
      save(KEY, key);
    }
    // While versions change, the answer can be from a server that does not know every field yet.
    const mended = town && mendTown(town);
    if (!mended || now === undefined) return;
    this.town = mended;
    this.others = mates ?? [];
    this.ahead = now - Date.now();
    save(TOWN, JSON.stringify(mended));
    this.askLater();
  }

  async build(id: BuildingId) {
    return (await this.ask("build", { id })).error ?? "";
  }
  async hunter(name: string, dye: string) {
    return (await this.ask("hunter", { name, dye })).error ?? "";
  }
  async improve(id: PartId) {
    return (await this.ask("improve", { id })).error ?? "";
  }
  async hunt() {
    // Without this message the server pays nothing at the end, so it is repeated as long as the hunt
    // lasts. The number tells the server that it is still the same hunt.
    const number = 1 + Math.floor(Math.random() * 2 ** 50);
    this.hunting = number;
    for (;;) {
      const { error = "" } = await this.ask("hunt", { number });
      if (error !== LOST || this.hunting !== number) return error;
      await new Promise((go) => setTimeout(go, 3000));
      if (this.hunting !== number) return error;
    }
  }
  finish(plates: number, ending: Ending, felled: Felled = {}) {
    this.hunting = 0;
    return this.insist("finish", { plates, ending, felled });
  }
  haul(goods: Goods) {
    return this.insist("haul", { goods });
  }
  /** Rewards take long to earn. A short break in the connection must not cost one. */
  private async insist(action: string, body: unknown) {
    for (let tries = 0; ; tries++) {
      const { won, error = "" } = await this.ask(action, body);
      if (error !== LOST || tries === 9) return { won, error };
      await new Promise((go) => setTimeout(go, 3000));
    }
  }
  async give() {
    return (await this.ask("give")).error ?? "";
  }
  async onward() {
    return (await this.ask("onward")).error ?? "";
  }
  mates() {
    return this.others;
  }
  link() {
    return this.key && new URL(`./town.html#town=${this.key}`, location.href).href;
  }
  async neighbours() {
    try {
      const r = await fetch(`${this.server}/api/shore`, { signal: AbortSignal.timeout(8000) });
      return ((await r.json()) as { towns: Neighbour[] }).towns;
    } catch {
      return undefined;
    }
  }
}

/** The town server marks the pages it serves. Everywhere else the town stays in the browser. */
export function openTown(): TownStore {
  const server = document.querySelector<HTMLMetaElement>('meta[name="town-server"]')?.content;
  return server ? new OnlineTown(server) : new LocalTown();
}
