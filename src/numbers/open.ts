import { make } from "../town/dom";
import { load, save } from "../town/save";
import { type Around, Counter, type Field, type Game, type Hall, type Home } from "./counter";
import { errorOf } from "./errors";
import { VERSION } from "./format";
import type { Hunter } from "./hunt";
import { hasTools, playerOf, refuses, type Signals, siteOf, tagOf, withoutMarks } from "./origin";
import { cardOf, pixelsOf } from "./pictures";

type Held = Parameters<Counter["hold"]>[0];
type Rules = Field | Hall;
interface Drawing {
  readonly renderer: {
    getContext(): WebGLRenderingContext | WebGL2RenderingContext;
    readonly domElement: { width: number; height: number };
  };
  readonly quality: { readonly lowered: number };
}

/** What the pages tell about a visit. */
export interface Numbers {
  /** Follows the hunt on this page. `weapon` names what is in hand. */
  watch(
    world: Field,
    drawing: Drawing,
    view: Game["view"],
    hall: () => Hall | null,
    weapon?: string,
  ): void;
  /** This page stays open and does not lead on to another one at once. */
  stay(): void;
  /** Takes note of what the player asks for, and hands it on. */
  hold<I extends Held>(input: I): I;
  /** After each step of the rules, before the page acts on its events. */
  step(rules: Rules, me: Hunter): void;
  /** The first and the last thing done for each picture. */
  begin(at: number): void;
  end(isLive: boolean): void;
}

const NOTHING: Numbers = {
  watch() {},
  stay() {},
  hold: (input) => input,
  step() {},
  begin() {},
  end() {},
};

const CHOICE = "numbers";
const KEPT = "numbers-visit";
/** This browser has shown the first screen, where the switch always is. */
const SEEN = "numbers-seen";
/** Milliseconds that the switch has to be in sight, all together, and how often that is looked at. */
const READ = 1000;
const GLANCE = 250;
const ABOUT =
  "We count how you play, how well it runs, your kind of device and the site you came from. It stays on our own server without your name or address, only with a code made from your town. After 90 days only daily totals stay.";
const REFUSED = "Your browser asks not to be counted, so you are not.";

const built: unknown = import.meta.env.VITE_GAME_VERSION;
const version = typeof built === "string" && VERSION.test(built) ? built : "unknown";

/**
 * Counts how the game is played, but only in the online version, whose pages name their server.
 * Everywhere else this does nothing at all. Call it before the address is read.
 */
export function openNumbers(home: Home, isTown = false): Numbers {
  const server = document.querySelector<HTMLMetaElement>('meta[name="town-server"]')?.content;
  // A saved hunt that plays again is nobody's visit.
  if (!server || new URLSearchParams(location.search).has("replay")) return NOTHING;
  try {
    return count(server, home, isTown);
  } catch {
    return NOTHING;
  }
}

function count(server: string, home: Home, isTown: boolean): Numbers {
  const query = new URLSearchParams(location.search);
  const clean = withoutMarks(location.search);
  if (clean !== location.search)
    history.replaceState(history.state, "", location.pathname + clean + location.hash);

  const isRefused = refuses(navigator as Navigator & Signals);
  const isChosen = () => !isRefused && load(CHOICE) !== "off";
  const counter = new Counter(
    around(server),
    {
      player: playerOf(navigator.webdriver === true, query),
      device: matchMedia("(pointer: coarse)").matches ? "touch" : "desktop",
      site: siteOf(document.referrer, location.hostname),
      tag: tagOf(query),
    },
    isChosen(),
  );
  counter.join(home, isTown);

  /** A fault in the counting ends the counting, never the game. */
  const safe =
    <A extends unknown[]>(run: (...args: A) => void) =>
    (...args: A) => {
      if (counter.isBroken) return;
      try {
        run(...args);
      } catch {
        counter.giveUp();
      }
    };

  // The switch is on the first screen. Whoever has not been there yet finds it on the page they are
  // on, because nothing may be sent before it was in sight.
  const actions = document.querySelector("#menu .actions");
  const isNew = !isRefused && load(SEEN) === null;
  const place = actions ?? (isNew ? document.querySelector("form#menu, main > #device") : null);
  const show = place
    ? addSwitch(
        place,
        isRefused,
        safe((isOn: boolean) => {
          save(CHOICE, isOn ? "on" : "off");
          if (isOn) counter.start();
          else counter.stop();
        }),
      )
    : () => {};
  show(counter.isOn);
  if (isRefused) return NOTHING;

  const follow = () => {
    if (isChosen()) counter.start();
    else counter.stop();
    show(counter.isOn);
  };
  setInterval(
    safe(() => counter.tick()),
    1000,
  );
  const touch = safe(() => counter.touch());
  for (const type of ["keydown", "pointerdown", "pointermove", "wheel", "touchstart"])
    window.addEventListener(type, touch, { capture: true, passive: true });
  document.querySelector("#play")?.addEventListener(
    "click",
    safe(() => counter.press()),
    { capture: true },
  );
  const isTool = hasTools(query);
  // Only the hunt may send a visitor on at once. It says itself when it stays.
  const isHunt = !isTool && !!actions;
  let stays = !isHunt;
  if (stays) counter.stay();
  // A first visit meets the menu while the game loads, on a pause, or after its hunt. Nothing is sent
  // before the switch was in sight long enough to be read and pressed, however fast the game loads.
  let isSeen = !isNew;
  let inSight = 0;
  /** When it was in sight at the last look, or -1. */
  let since = -1;
  const look = () => {
    const now = performance.now();
    const was = since;
    since = !document.hidden && actions?.getClientRects().length ? now : -1;
    if (was < 0 || since < 0) return;
    // While the page stands still, nobody can press anything.
    inSight += Math.min(now - was, 2 * GLANCE);
    if (inSight < READ) return;
    clearInterval(glances);
    isSeen = true;
    remember();
    reveal();
  };
  const glances = isSeen || !actions ? undefined : setInterval(safe(look), GLANCE);
  let isShown = false;
  // A page that leads on at once shows the switch too briefly for anyone to find it there.
  const remember = () => {
    if (isSeen && isShown) save(SEEN, "yes");
  };
  const reveal = safe(() => {
    if (!stays || isShown || (isHunt && !isSeen) || document.hidden || (isNew && !place)) return;
    // The second picture comes after the first one was on the screen.
    requestAnimationFrame(() =>
      requestAnimationFrame(
        safe(() => {
          if (isShown || document.hidden) return;
          isShown = true;
          remember();
          counter.shown();
        }),
      ),
    );
  });
  const stay = () => {
    if (isShown) return;
    stays = true;
    safe(() => counter.stay())();
    reveal();
  };
  reveal();

  const leave = safe(() => counter.leave());
  document.addEventListener(
    "visibilitychange",
    safe(() => {
      if (document.hidden) return counter.leave();
      counter.rest();
      reveal();
    }),
  );
  window.addEventListener("pagehide", leave);
  window.addEventListener(
    "pageshow",
    safe((e: PageTransitionEvent) => {
      if (!e.persisted) return;
      counter.resume();
      follow();
    }),
  );
  // Another tab switched it.
  window.addEventListener(
    "storage",
    safe((e: StorageEvent) => e.key === CHOICE && follow()),
  );

  const here = new URL(import.meta.env.DEV ? "../" : "./", import.meta.url).href;
  window.addEventListener(
    "error",
    safe((e: ErrorEvent) => counter.fail(errorOf(e.error, here, e))),
  );
  window.addEventListener(
    "unhandledrejection",
    safe((e: PromiseRejectionEvent) => counter.fail(errorOf(e.reason, here))),
  );

  return {
    watch: safe((world, { renderer, quality }, view, hall, weapon) =>
      counter.watch({
        world,
        hall,
        view,
        quality,
        weapon,
        card: () => {
          const gl = renderer.getContext();
          const info = gl.getExtension("WEBGL_debug_renderer_info");
          const name: unknown = gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
          return cardOf(typeof name === "string" ? name : "");
        },
        pixels: () => pixelsOf(renderer.domElement.width, renderer.domElement.height),
      }),
    ),
    stay,
    hold: (input) => counter.hold(input),
    // Written out, because these run for every step and every picture and must not make anything.
    step(rules, me) {
      try {
        // Whoever plays before the town answered stays on this page.
        if (!stays) stay();
        counter.step(rules, me);
      } catch {
        counter.giveUp();
      }
    },
    begin(at) {
      try {
        counter.begin(at);
      } catch {
        counter.giveUp();
      }
    },
    end(isLive) {
      try {
        counter.end(isLive);
      } catch {
        counter.giveUp();
      }
    },
  };
}

function around(server: string): Around {
  // Without storage for the tab, this page alone is the visit.
  let store: Storage | null = null;
  try {
    store = window.sessionStorage;
  } catch {
    store = null;
  }
  return {
    version,
    now: () => Date.now(),
    clock: () => performance.now(),
    isHidden: () => document.hidden,
    read: () => store?.getItem(KEPT) ?? null,
    keep(text) {
      if (!store) return;
      try {
        if (text === null) store.removeItem(KEPT);
        else store.setItem(KEPT, text);
      } catch {
        store = null;
      }
    },
    post: (text, stop) => {
      const key = load("town-key");
      return fetch(`${server}/api/numbers`, {
        method: "POST",
        headers: key ? { authorization: `Bearer ${key}` } : {},
        body: text,
        keepalive: true,
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal: stop,
      }).then((answer) => answer.status);
    },
    after: (ms, run) => {
      const timer = setTimeout(run, ms);
      return () => clearTimeout(timer);
    },
    soon: (run) => {
      if (window.requestIdleCallback) window.requestIdleCallback(run, { timeout: 2000 });
      else setTimeout(run, 0);
    },
  };
}

/** One small word with the switch behind it. Returns how to show its state. */
function addSwitch(after: Element, isRefused: boolean, choose: (isOn: boolean) => void) {
  const box = make("details");
  box.id = "numbers";
  const label = make("label");
  const input = document.createElement("input");
  input.type = "checkbox";
  input.setAttribute("role", "switch");
  input.disabled = isRefused;
  input.setAttribute("aria-describedby", "numbers-about");
  const state = make("span");
  state.setAttribute("aria-hidden", "true");
  label.append(input, "Count my visits", state);
  const about = make("div");
  about.id = "numbers-about";
  if (isRefused) about.append(make("strong", "", REFUSED));
  about.append(make("p", "", ABOUT));
  const inside = make("div");
  inside.append(label, about);
  box.append(make("summary", "", "Privacy"), inside);
  after.after(box);
  const show = (isOn: boolean) => {
    input.checked = isOn;
    state.textContent = isOn ? "On" : "Off";
  };
  input.onchange = () => {
    choose(input.checked);
    show(input.checked);
  };
  return show;
}
