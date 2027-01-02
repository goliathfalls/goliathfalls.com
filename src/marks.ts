import type { Numbers } from "./numbers/open";
import type { View } from "./render/scene";
import type { Inside } from "./sim/inside";
import type { World } from "./sim/world";
import type { Watcher } from "./speed";

const opened = performance.now();
const asked = new URLSearchParams(location.search).get("speed");

/** When each part of the start was done, in milliseconds since the page was opened. */
const marks: Record<string, number> = {};
/** Notes a moment of the start for `?speed`. Any script may call it. Costs nothing otherwise. */
export const mark: (name: string) => void =
  asked === null
    ? () => {}
    : (name) => {
        marks[name] ??= performance.now();
      };

/** The same hunt for everyone who measures. */
export function forSpeed(query: URLSearchParams) {
  if (asked === null) return query;
  // An earlier script may have loaded this file and left a mark of its own.
  marks.script ??= Object.keys(marks).length ? performance.now() : opened;
  // The quality of the picture reads the address itself.
  if ([...query.keys()].some((name) => name !== "speed")) {
    try {
      history.replaceState(history.state, "", `?speed=${asked}`);
    } catch {
      // Some browsers refuse this on a page opened from a folder.
    }
  }
  return new URLSearchParams("bot&seed=1&map=0");
}

/** With `?speed`, follows the pictures and rule steps that the game tells its counter about. */
export function withSpeed(numbers: Numbers): Numbers {
  if (asked === null) return numbers;
  const loading = import("./speed");
  // Pictures drawn before the report has loaded.
  const early: number[] = [];
  let watcher: Watcher = {
    begin(at) {
      early.push(at, performance.now(), 0);
    },
    step() {},
    end() {
      early[early.length - 1] = performance.now();
    },
  };
  let hidden = document.hidden;
  const hide = () => {
    hidden ||= document.hidden;
  };
  document.addEventListener("visibilitychange", hide);
  return {
    ...numbers,
    watch(...args) {
      numbers.watch(...args);
      const [world, view, , hall] = args;
      loading.then(
        ({ watch }) => {
          document.removeEventListener("visibilitychange", hide);
          const game = {
            world: world as unknown as World,
            view: view as unknown as View,
            hall: hall as () => Inside | null,
          };
          watcher = watch(game, marks, early, Number(asked), hidden);
        },
        () => {
          const line = document.createElement("p");
          line.textContent = "The speed report did not load. Open the page again.";
          line.style.cssText = "position:fixed;top:0;left:0;margin:0;padding:8px;background:#000";
          document.body.append(line);
        },
      );
    },
    step(rules, me) {
      numbers.step(rules, me);
      watcher.step(rules);
    },
    begin(at) {
      watcher.begin(at);
      numbers.begin(at);
    },
    end(isLive) {
      numbers.end(isLive);
      watcher.end();
    },
  };
}
