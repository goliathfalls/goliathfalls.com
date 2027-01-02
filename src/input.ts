import type { Vector3 } from "three";
import { type Input, idle } from "./sim/fighter";
import { Touch } from "./touch";
import type { Hands } from "./words";

/** How near the side of the window the mouse has to be, as a share of it, and radians a second. */
const EDGE = 0.03;
const EDGE_TURN = 1.8;

/** Keyboard, mouse, controller and touch. Turns them into what the sim understands. */
export class Controls {
  yaw = Math.PI;
  pitch = -0.08;
  locked = false;
  /** False while the menu is open. Stays true when a browser refuses to capture the mouse. */
  active = false;
  /** True while the game loads. Then no key and no click counts, whatever `active` says. */
  isLoading = false;
  /** Seconds since the player last turned the view. */
  private still = 9;
  private readonly keys = new Set<string>();
  private readonly buttons = new Set<number>();
  private readonly touch: Touch;
  /** When set, a press too short to be seen by the next step still counts once. */
  keepsTaps = false;
  private readonly tapped = new Set<"hook" | "strike" | "dodge">();
  /** -1 or 1 while the mouse stands at that side of the window. */
  private edge = 0;
  /** The browser was asked for the mouse and said no. */
  private isRefused = false;
  /** What the player used last, so that hints name the right keys. */
  private usesPad = false;
  /** The name a controller gives itself. */
  padName = "";
  /** The button that closed the menu must not leap as well. */
  private padRests = false;
  private readonly padWas = { go: false, menu: false };

  constructor(private readonly target: HTMLElement) {
    this.touch = new Touch(target, (x, y) => this.listens && this.turn(x, y));
    window.addEventListener("keydown", (e) => {
      this.usesPad = false;
      if (e.code === "Space" && this.active) e.preventDefault();
      this.keys.add(e.code);
      if (this.listens && !e.repeat && e.code === "Space") this.tapped.add("dodge");
      if (this.listens && !e.repeat && e.code === "KeyE") this.tapped.add("hook");
    });
    window.addEventListener("keyup", (e) => this.keys.delete(e.code));
    window.addEventListener("mousedown", (e) => {
      this.usesPad = false;
      if (!this.listens) return;
      // A browser can refuse the mouse for a moment, such as right after Escape. So ask again.
      if (!this.locked) this.lock();
      this.buttons.add(e.button);
      if (e.button === 0) this.tapped.add("strike");
      if (e.button === 2) this.tapped.add("hook");
    });
    window.addEventListener("mouseup", (e) => this.buttons.delete(e.button));
    window.addEventListener("contextmenu", (e) => e.preventDefault());
    window.addEventListener("blur", () => this.clear());
    window.addEventListener("mousemove", (e) => {
      if (this.listens) this.turn(e.movementX * 0.0022, e.movementY * 0.0022);
      const x = e.clientX / innerWidth;
      this.edge = x < EDGE ? -1 : x > 1 - EDGE ? 1 : 0;
    });
    // Older browsers answer with this event alone.
    document.addEventListener("pointerlockerror", () => {
      this.isRefused = true;
    });
    document.addEventListener("pointerlockchange", () => {
      this.locked = document.pointerLockElement === target;
      if (this.locked) this.isRefused = false;
      if (!this.locked) {
        this.active = false;
        this.clear();
      }
    });
  }

  private get listens() {
    return this.active && !this.isLoading;
  }
  lock() {
    this.active = true;
    // When a browser refuses, the game still plays: the mouse then works until the window edge.
    // Phones have no mouse to capture at all.
    Promise.resolve(this.target.requestPointerLock?.()).catch(() => {
      this.isRefused = true;
    });
  }
  /** Stops listening while the menu is open. A captured mouse is let go too. */
  rest() {
    this.active = false;
    this.clear();
    document.exitPointerLock?.();
  }
  get hands(): Hands {
    if (this.usesPad) return "pad";
    return document.body.classList.contains("touched") ? "thumbs" : "keys";
  }
  private get pad() {
    return navigator.getGamepads?.().find((p) => p?.mapping === "standard") ?? null;
  }
  /**
   * Once for each picture, also in the menu: what was just pressed there. "go" is the lowest
   * button, "menu" the one in the middle.
   */
  padPress(): "go" | "menu" | null {
    const { pad, padWas } = this;
    if (!pad) {
      this.usesPad = false;
      return null;
    }
    if (pad.buttons.some((b) => b.pressed) || pad.axes.some((v) => Math.abs(v) > 0.4)) {
      this.usesPad = true;
      this.padName = pad.id;
    }
    const go = !!pad.buttons[0]?.pressed;
    const menu = !!pad.buttons[9]?.pressed;
    const now = menu && !padWas.menu ? "menu" : go && !padWas.go ? "go" : null;
    Object.assign(padWas, { go, menu });
    if (!pad.buttons.some((b) => b.pressed)) this.padRests = false;
    if (!this.listens) this.padRests = true;
    return now;
  }
  /** Tells the buttons on a touch screen whether the hunter hangs on the cable. */
  cable(isOn: boolean) {
    this.touch.cable(isOn);
  }
  private clear() {
    this.keys.clear();
    this.buttons.clear();
    this.tapped.clear();
    this.touch.clear();
    this.edge = 0;
  }
  /** The view turns by so much, right and down positive. */
  turn(x: number, y: number) {
    if (x || y) this.still = 0;
    this.yaw -= x;
    this.pitch = Math.min(1.35, Math.max(-1.1, this.pitch - y));
  }
  /** Seconds since the player last turned the view. */
  get idle() {
    return this.still;
  }
  look(out: Vector3) {
    const c = Math.cos(this.pitch);
    return out.set(Math.sin(this.yaw) * c, Math.sin(this.pitch), Math.cos(this.yaw) * c);
  }

  read(dt: number): Input {
    const input = idle();
    this.still += dt;
    // Where the browser refuses the mouse it stops at the edge, and nobody could turn round. So the
    // view goes on there.
    if (this.isRefused && this.hands === "keys" && document.hasFocus())
      this.turn(this.edge * EDGE_TURN * dt, 0);
    const key = (...codes: string[]) => codes.some((c) => this.keys.has(c));
    input.x = Number(key("KeyD", "ArrowRight")) - Number(key("KeyA", "ArrowLeft"));
    input.y = Number(key("KeyW", "ArrowUp")) - Number(key("KeyS", "ArrowDown"));
    input.hook = this.buttons.has(2) || key("KeyE");
    input.strike = this.buttons.has(0);
    input.dodge = key("Space");
    input.brace = key("ShiftLeft", "ShiftRight");
    input.call = key("KeyQ");
    const { pad } = this;
    if (pad) {
      const dead = (v: number) => (Math.abs(v) < 0.16 ? 0 : v);
      input.x = Math.max(-1, Math.min(1, input.x + dead(pad.axes[0])));
      input.y = Math.max(-1, Math.min(1, input.y - dead(pad.axes[1])));
      this.turn(dead(pad.axes[2]) * 2.8 * dt, dead(pad.axes[3]) * 2.1 * dt);
      const on = (i: number) => !this.padRests && (pad.buttons[i]?.pressed ?? false);
      input.hook ||= on(7);
      input.strike ||= on(2);
      input.dodge ||= on(0);
      input.brace ||= on(6);
      input.call ||= on(3);
    }
    this.touch.read(input);
    if (this.keepsTaps) {
      for (const name of this.tapped) input[name] = true;
      for (const name of this.touch.tapped) input[name] = true;
    }
    this.tapped.clear();
    this.touch.tapped.clear();
    this.look(input.look);
    return input;
  }
}
