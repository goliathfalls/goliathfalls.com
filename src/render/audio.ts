import type { Feel } from "../sim/stages";
import type { Move } from "../sim/weapons";
import { load, save } from "../town/save";
import { type Mood, Music, type Style } from "./music";

const STYLES: (Style | "off")[] = ["voices", "strings", "horns", "off"];
const KEPT = "music";
const LOUD = 0.24;
/** Pitch at the start and the end, and length, of the ring each move makes. */
const VOICES: Record<Move, [number, number, number]> = {
  quick: [720, 420, 0.16],
  heavy: [380, 110, 0.5],
  arrive: [1100, 260, 0.4],
  pass: [1400, 500, 0.45],
  dive: [300, 70, 0.6],
  rise: [320, 900, 0.35],
  counter: [980, 300, 0.35],
  wrench: [200, 60, 0.7],
};

/**
 * Lets the browser start its sound service in the background, and calls `done` once it runs. The
 * first `AudioContext` would otherwise stop the page for up to 1.4 s while it waits for that.
 * Asking which devices there are is only the way to start it: nobody is asked for permission, no
 * microphone is opened, and the list is neither read nor kept. Without an answer `done` never comes.
 */
function wakeSound(done: () => void) {
  try {
    navigator.mediaDevices?.enumerateDevices().then(
      () => done(),
      () => {},
    );
  } catch {
    // Then the sound opens at the click.
  }
}

/** All sound is made in code for now, so nothing has to be downloaded or licensed. */
export class Sound {
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private wind!: GainNode;
  private gust!: BiquadFilterNode;
  private noise!: AudioBuffer;
  private music!: Music;
  private musicOut!: GainNode;
  /** What plays now. */
  style: Style | "off" = STYLES.find((s) => s === load(KEPT)) ?? "voices";
  private heart?: ReturnType<typeof setInterval>;
  private cable!: { gain: GainNode; osc: OscillatorNode };
  /** Opened ahead. Until `start` it is kept apart, so that nothing is asked of it. */
  private waiting: AudioContext | null = null;
  /** What sounds all the time. */
  private loops: AudioScheduledSourceNode[] = [];
  private last: AudioNode | null = null;
  /** The one context of the page, when others play through it too. `stop` leaves it open. */
  private shared: AudioContext | null = null;
  protected isShared = false;
  /** The browser's sound service runs, so `prepare` is quick. */
  isAwake = false;

  /** Call it as early as the page can. */
  wake() {
    wakeSound(() => {
      this.isAwake = true;
    });
  }

  /** The context to play through. Throws where the browser gives none. */
  protected context() {
    if (!this.isShared) return new AudioContext();
    if (!this.shared || this.shared.state === "closed") this.shared = new AudioContext();
    return this.shared;
  }

  /**
   * Makes everything ready before the first click, because opening the sound stops the page for a
   * moment. Nothing is heard. Where a browser refuses it before a click, `start` tries again.
   * Says whether it is ready.
   */
  prepare() {
    if (this.ctx || this.waiting) return true;
    let ctx: AudioContext | null = null;
    try {
      ctx = this.context();
      if (ctx.state === "closed") throw new Error("The sound is closed");
      this.build(ctx);
      this.waiting = ctx;
      return true;
    } catch {
      this.loops = [];
      this.last?.disconnect();
      this.last = null;
      this.shared = null;
      if (ctx && ctx.state !== "closed") void ctx.close?.()?.catch(() => {});
      return false;
    }
  }

  start() {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const ahead = this.waiting?.state === "closed" ? null : this.waiting;
    this.waiting = null;
    const ctx = ahead ?? this.context();
    if (!ahead) this.build(ctx);
    this.ctx = ctx;
    for (const loop of this.loops) loop.start();
    this.tune();
    if (ahead || this.isShared) void ctx.resume();
  }

  private build(ctx: AudioContext) {
    const squash = ctx.createDynamicsCompressor();
    this.last = squash;
    this.out = ctx.createGain();
    this.out.gain.value = 0.7;
    this.out.connect(squash).connect(ctx.destination);
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    // Sea wind.
    const wind = ctx.createBufferSource();
    wind.buffer = this.noise;
    wind.loop = true;
    const low = ctx.createBiquadFilter();
    this.gust = low;
    low.type = "lowpass";
    low.frequency.value = 420;
    const gain = ctx.createGain();
    gain.gain.value = 0.1;
    this.wind = gain;
    const slow = ctx.createOscillator();
    slow.frequency.value = 0.11;
    const depth = ctx.createGain();
    depth.gain.value = 190;
    slow.connect(depth).connect(low.frequency);
    wind.connect(low).connect(gain).connect(this.out);
    // The cable sings as it tightens.
    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    const band = ctx.createBiquadFilter();
    band.type = "bandpass";
    band.Q.value = 7;
    band.frequency.value = 520;
    const cg = ctx.createGain();
    cg.gain.value = 0;
    osc.connect(band).connect(cg).connect(this.out);
    this.loops = [wind, slow, osc];
    this.cable = { gain: cg, osc };
    this.musicOut = ctx.createGain();
    this.musicOut.gain.value = 0;
    this.musicOut.connect(this.out);
    this.music = new Music(ctx, this.musicOut, "voices");
  }

  /** Falls silent for good, until `start` is called again. */
  stop() {
    clearInterval(this.heart);
    const ctx = this.ctx ?? this.waiting;
    if (ctx && this.isShared) {
      // The context stays open for the others, so only what is ours ends.
      if (this.ctx) for (const loop of this.loops) loop.stop();
      this.last?.disconnect();
    } else void ctx?.close();
    this.ctx = this.waiting = this.last = null;
    this.loops = [];
  }

  /** What was started while the sound stands still would all be heard at once later. */
  private get running() {
    return this.ctx?.state === "running" ? this.ctx : null;
  }

  /** What the music should follow. Call it with every picture. */
  mood(now: Mood) {
    if (this.ctx?.state === "running" && this.style !== "off") this.music.play(now);
  }
  /** Who plays: voices, strings, horns, or nobody. The choice is remembered. */
  swap() {
    this.style = STYLES[(STYLES.indexOf(this.style) + 1) % STYLES.length];
    save(KEPT, this.style);
    this.tune();
  }
  private tune() {
    if (!this.ctx) return;
    if (this.style !== "off") this.music.style = this.style;
    this.musicOut.gain.setTargetAtTime(this.style === "off" ? 0 : LOUD, this.ctx.currentTime, 0.1);
  }

  private burst(freq: number, time: number, volume: number, type: BiquadFilterType = "lowpass") {
    const ctx = this.running;
    if (!ctx || volume < 0.01) return;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, ctx.currentTime);
    f.frequency.exponentialRampToValueAtTime(Math.max(40, freq * 0.25), ctx.currentTime + time);
    const g = ctx.createGain();
    g.gain.setValueAtTime(volume, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + time);
    s.connect(f).connect(g).connect(this.out);
    s.start(0, Math.random());
    s.stop(ctx.currentTime + time);
  }
  private tone(
    from: number,
    to: number,
    time: number,
    volume: number,
    type: OscillatorType = "sine",
  ) {
    const ctx = this.running;
    if (!ctx || volume < 0.01) return;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, ctx.currentTime);
    o.frequency.exponentialRampToValueAtTime(to, ctx.currentTime + time);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(volume, ctx.currentTime + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + time);
    o.connect(g).connect(this.out);
    o.start();
    o.stop(ctx.currentTime + time);
  }

  impact(near: number) {
    this.tone(74, 24, 1.3, 0.95 * near);
    this.burst(900, 1.5, 0.6 * near);
  }
  hook(plate: boolean) {
    this.tone(plate ? 1250 : 520, plate ? 880 : 300, plate ? 0.5 : 0.16, 0.16, "triangle");
    this.burst(4200, 0.1, 0.25, "highpass");
  }
  throwing() {
    this.burst(2600, 0.2, 0.14, "bandpass");
  }
  rip() {
    this.tone(170, 32, 2.2, 0.8, "sawtooth");
    this.burst(3200, 2.3, 0.9);
    this.tone(980, 240, 1.5, 0.22, "triangle");
  }
  snap() {
    this.burst(5200, 0.22, 0.6, "highpass");
    this.tone(700, 90, 0.35, 0.3, "square");
  }
  hurt() {
    this.tone(140, 50, 0.3, 0.5, "square");
  }
  strike(hit: boolean) {
    this.burst(hit ? 2400 : 1300, 0.14, hit ? 0.35 : 0.12, "bandpass");
    if (hit) this.tone(620, 380, 0.2, 0.14, "triangle");
  }
  /** Each move has its own voice. A blow that glances off only clinks. */
  blow(move: Move, hit: boolean, weight: number, feel: Feel) {
    const [from, to, time] = VOICES[move];
    this.burst(
      hit ? 1800 + from : 1300,
      0.1 + time * 0.5,
      hit ? 0.3 + weight * 0.2 : 0.12,
      "bandpass",
    );
    if (!hit) return;
    if (feel === "dull") {
      this.tone(1500, 1350, 0.12, 0.08, "square");
      this.tone(2230, 2100, 0.08, 0.04, "triangle");
      return;
    }
    const k = feel === "deep" ? 1 : 0.7;
    this.tone(from, to, time, 0.16 * k, "triangle");
    this.tone(from * 1.51, to * 1.49, time * 0.8, 0.06 * k, "sine");
    if (weight > 0.5) this.tone(130, 42, 0.25 + weight * 0.2, 0.5 * weight * k);
  }
  /** The wind-up is full. */
  wound() {
    this.tone(880, 1320, 0.18, 0.1, "triangle");
  }
  /** A seam opens in the armour. */
  seam() {
    this.tone(500, 1500, 0.25, 0.12, "triangle");
    this.burst(4200, 0.2, 0.2, "highpass");
  }
  /** A blow went past. */
  evaded() {
    this.burst(3000, 0.35, 0.25, "bandpass");
    this.tone(660, 990, 0.25, 0.1, "sine");
  }
  /** Bronze gives way: first a crack, then a groan. */
  crack(stage: number) {
    this.burst(3600, 0.3, 0.45, "highpass");
    this.tone(stage > 1 ? 210 : 540, stage > 1 ? 90 : 260, 0.6, 0.3, "sawtooth");
  }
  roar() {
    this.tone(58, 92, 1.3, 0.7, "sawtooth");
    this.tone(87, 44, 2.6, 0.55, "sawtooth");
    this.burst(600, 2.4, 0.5);
  }
  horn() {
    this.tone(196, 196, 1.5, 0.28, "sawtooth");
    this.tone(294, 294, 1.5, 0.16, "sawtooth");
  }
  /** The reed in its throat whistles, it gulps in air, and then there is nothing to hear. */
  breath(part: "whistle" | "gulp" | "hush") {
    if (part === "whistle") {
      this.tone(620, 1240, 2.3, 0.16, "triangle");
      this.tone(623, 1252, 2.3, 0.1, "sine");
      this.burst(2600, 2.3, 0.16, "bandpass");
    } else if (part === "gulp") {
      this.burst(1500, 1, 0.75, "bandpass");
      this.tone(1240, 1480, 0.7, 0.1, "triangle");
      this.tone(60, 96, 0.8, 0.5);
    }
    if (this.ctx)
      this.wind.gain.setTargetAtTime(part === "hush" ? 0 : 0.1, this.ctx.currentTime, 0.08);
  }
  /** The bell it has for a head picks up a noise. */
  heard(loud = 1) {
    this.tone(523, 494, 0.7 * loud, 0.035 * loud, "triangle");
  }
  /** One log knocks against another. */
  wood() {
    this.tone(330, 190, 0.11, 0.16, "triangle");
    this.burst(1500, 0.07, 0.2, "bandpass");
  }
  /** A defender or a giant is about to attack. */
  warn(big: boolean) {
    this.tone(big ? 330 : 660, big ? 495 : 990, big ? 0.6 : 0.4, big ? 0.2 : 0.07, "triangle");
  }
  gone() {
    this.burst(1900, 0.7, 0.35, "bandpass");
    this.tone(540, 200, 1, 0.12, "triangle");
  }
  bloom() {
    for (const [i, f] of [262, 330, 392, 523].entries())
      this.tone(f, f * 1.003, 1.6 + i * 0.5, 0.13);
  }
  /** Back on the shore. */
  outside() {
    clearInterval(this.heart);
    if (this.ctx) this.wind.gain.setTargetAtTime(0.1, this.ctx.currentTime, 0.6);
  }
  /** Inside the giant: no wind, only a slow heart. In a dead one, not even that. */
  inside(alive = true) {
    const ctx = this.ctx;
    clearInterval(this.heart);
    if (!ctx) return;
    this.wind.gain.setTargetAtTime(0.025, ctx.currentTime, 0.6);
    this.bloom();
    if (!alive) return;
    this.heart = setInterval(() => {
      if (ctx.state !== "running" || document.hidden) return;
      this.tone(52, 34, 0.35, 0.5);
      setTimeout(() => this.tone(46, 30, 0.4, 0.35), 260);
    }, 2618);
  }
  haul(caught: boolean) {
    this.burst(caught ? 1500 : 800, caught ? 0.5 : 0.2, caught ? 0.7 : 0.25);
    this.tone(
      caught ? 240 : 150,
      caught ? 60 : 90,
      caught ? 0.6 : 0.2,
      caught ? 0.5 : 0.2,
      "sawtooth",
    );
  }
  /** Open the sea wind up at speed. The hush and the quieter air inside still apply. */
  rush(speed: number) {
    if (!this.ctx) return;
    const air = Math.max(0, Math.min(1, (speed - 15) / 45));
    this.gust.frequency.setTargetAtTime(420 + 2400 * air * air, this.ctx.currentTime, 0.09);
  }
  strain(amount: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    this.cable.gain.gain.setTargetAtTime(amount * 0.16, ctx.currentTime, 0.05);
    this.cable.osc.frequency.setTargetAtTime(70 + amount * 130, ctx.currentTime, 0.05);
  }
}
