import type { SoundName } from "./names";

/**
 * Plays the recorded sounds and the music. The recordings come in packs: plain scripts that hold
 * the sounds as text, because a page opened from a folder may not fetch files.
 */
type Index = Record<string, [start: number, length: number]>;
type Receive = (pack: string, text: string) => void;
declare global {
  var goliathPack: Receive | undefined;
}

export type Piece = "approach" | "fight" | "inside" | "heart" | "town";
export type Accent = "torn" | "fall" | "lost";
/** One bar of the pieces that keep strict time: three beats at 75 a minute. */
const BAR = 2.4;
/** The quiet pieces inside a giant were lost under the blows. */
const LOUD: Partial<Record<Piece, number>> = { inside: 1.8, heart: 1.5 };
const STRICT: ReadonlySet<Piece> = new Set(["fight", "inside"]);

/** When the next bar of a piece begins. A piece without a strict beat can be left at once. */
export const nextBar = (piece: Piece | null, began: number, now: number, bar = BAR) =>
  piece && STRICT.has(piece) ? began + Math.ceil((now - began) / bar - 1e-6) * bar : now;

/** A pack is the length of its list, the list, and then the sounds. */
export function openPack(data: Uint8Array<ArrayBuffer>) {
  const size = new DataView(data.buffer, data.byteOffset).getUint32(0, true);
  const index: Index = JSON.parse(new TextDecoder().decode(data.subarray(4, 4 + size)));
  return { index, bytes: data.subarray(4 + size) };
}
/**
 * Gets a pack from its address. In the ZIP the address is a script, because a page opened from a
 * folder may not fetch. Everywhere else it is the pack itself.
 */
const getPack = (pack: string, address: string, report: (share: number) => void) =>
  address.endsWith(".js") ? byScript(pack, address) : byFetch(pack, address, report);
async function byFetch(pack: string, address: string, report: (share: number) => void) {
  const answer = await fetch(address);
  if (!answer.ok || !answer.body) throw new Error(`no sound pack ${pack}: ${answer.status}`);
  const size = Number(answer.headers.get("content-length"));
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let got = 0;
  for (const reader = answer.body.getReader(); ; ) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    if (size) report(Math.min(1, got / size));
  }
  return openPack(new Uint8Array(await new Blob(parts).arrayBuffer()));
}
function byScript(pack: string, address: string) {
  let found: ReturnType<typeof openPack> | undefined;
  return new Promise<ReturnType<typeof openPack>>((done, fail) => {
    const tag = document.createElement("script");
    // Packs come one after the other, so the script that runs is the one just added.
    window.goliathPack = (_, text) => {
      const raw = atob(text);
      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      found = openPack(bytes);
    };
    tag.src = address;
    tag.onload = () => (found ? done(found) : fail(new Error(`${pack} is empty`)));
    tag.onerror = () => fail(new Error(`no sound pack ${pack}`));
    document.head.append(tag);
  });
}

/** Sounds ready to play. They are decoded before the fight, never when one is needed. */
export class Shelf {
  readonly sounds = new Map<string, AudioBuffer>();
  readonly kinds = new Map<string, string[]>();

  /** Decodes a few sounds at a time, so that the game keeps its frames. `report` gets 0 to 1. */
  async load(pack: string, address: string, report: (share: number) => void = () => {}) {
    const { index, bytes } = await getPack(pack, address, (share) => report(share / 2));
    // Needs no click, unlike a context that plays. 48 kHz is what the recordings are made in.
    const ctx = new OfflineAudioContext(1, 1, 48000);
    const names = Object.keys(index);
    const all = names.length;
    let ready = 0;
    const take = async () => {
      for (let name = names.pop(); name; name = names.pop()) {
        const [start, length] = index[name];
        this.add(name, await ctx.decodeAudioData(bytes.slice(start, start + length).buffer));
        report(0.5 + ++ready / all / 2);
      }
    };
    await Promise.all([take(), take(), take()]);
  }
  add(name: string, sound: AudioBuffer) {
    this.sounds.set(name, sound);
    const kind = name.replace(/-\d+$/, "");
    this.kinds.set(kind, [...(this.kinds.get(kind) ?? []), name]);
  }
}

interface How {
  gain?: number;
  /** Seconds from now. */
  late?: number;
  pan?: number;
  /** How much of its high tones the distance takes, 0 to 1. */
  dull?: number;
  /** How far its pitch may differ each time. */
  bend?: number;
  pitch?: number;
  /** Without the echo of the hall. */
  isDry?: boolean;
  /** It steps back for a warning, like the music and the sea. */
  isSoft?: boolean;
}
/** The echo of a wet hall: how long it lasts in seconds, and its highest tones. */
const ECHO = { time: 2.4, wait: 0.03, tones: 3200 };

type Playing = { from: AudioBufferSourceNode; gain: GainNode };
export class Samples {
  private last = new Map<string, string>();
  private loops = new Map<string, Playing>();
  private piece: Piece | null = null;
  private began = 0;
  private track: Playing | null = null;
  private musicOut: GainNode;
  /** Warnings turn down everything that runs through this. */
  private under: GainNode;
  /** What goes in here comes back as the one echo that all sounds share. */
  private hall: GainNode;

  constructor(
    private ctx: BaseAudioContext,
    private out: AudioNode,
    private shelf: Shelf,
  ) {
    this.under = ctx.createGain();
    this.under.connect(out);
    this.musicOut = ctx.createGain();
    this.musicOut.connect(this.under);
    this.hall = ctx.createGain();
    this.hall.gain.value = 0;
    const echo = ctx.createConvolver();
    echo.buffer = this.echo();
    const low = ctx.createBiquadFilter();
    low.type = "lowpass";
    low.frequency.value = ECHO.tones;
    this.hall.connect(echo).connect(low).connect(out);
  }
  /** Noise that dies away, a different one for each ear. */
  private echo() {
    const { sampleRate } = this.ctx;
    const buffer = this.ctx.createBuffer(2, Math.round(ECHO.time * sampleRate), sampleRate);
    for (const side of [0, 1]) {
      const data = buffer.getChannelData(side);
      for (let i = Math.round(ECHO.wait * sampleRate); i < data.length; i++)
        data[i] = (Math.random() * 2 - 1) * 10 ** ((-3 * i) / data.length);
    }
    return buffer;
  }
  /** Ends everything that runs on. */
  end() {
    for (const { from } of this.loops.values()) from.stop();
    this.loops.clear();
    this.track?.from.stop();
    this.track = this.piece = null;
  }
  /** How much of each sound comes back from the walls. 0 is the open shore. */
  room(wet: number) {
    this.hall.gain.setTargetAtTime(wet, this.ctx.currentTime, 0.3);
  }

  has(kind: SoundName) {
    return this.shelf.kinds.has(kind);
  }

  /** What is asked for while nothing can be heard would all sound at once later. */
  private get isHeard() {
    return !(this.ctx instanceof AudioContext) || this.ctx.state === "running";
  }
  /** Plays one of the recordings of a sound, never the same one twice in a row. */
  play(kind: SoundName, how: How = {}) {
    const { gain = 1, late = 0, pan = 0, dull = 0, bend = 0.05, pitch = 1, isDry, isSoft } = how;
    const all = this.shelf.kinds.get(kind);
    if (!all || gain < 0.01 || !this.isHeard) return false;
    const fresh = all.length > 1 ? all.filter((n) => n !== this.last.get(kind)) : all;
    const name = fresh[Math.floor(Math.random() * fresh.length)];
    this.last.set(kind, name);
    const from = this.ctx.createBufferSource();
    from.buffer = this.shelf.sounds.get(name) ?? null;
    from.playbackRate.value = pitch + (Math.random() * 2 - 1) * bend;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    let end: AudioNode = from.connect(g);
    if (dull > 0) {
      const low = this.ctx.createBiquadFilter();
      low.type = "lowpass";
      low.frequency.value = 14000 * (1 - dull) ** 2 + 500;
      end = end.connect(low);
    }
    if (pan) {
      const side = this.ctx.createStereoPanner();
      side.pan.value = pan;
      end = end.connect(side);
    }
    end.connect(isSoft ? this.under : this.out);
    if (!isDry) end.connect(this.hall);
    from.start(this.ctx.currentTime + late);
    return true;
  }
  /** A warning comes first: music and sea step back while it lasts. */
  warn(kind: SoundName, seconds: number, depth = 0.45, gain = 1, pitch = 1) {
    if (!this.play(kind, { gain, bend: 0, pitch })) return false;
    this.hold(depth, seconds);
    return true;
  }
  hold(depth: number, seconds: number) {
    const now = this.ctx.currentTime;
    this.under.gain.cancelScheduledValues(now);
    this.under.gain.setTargetAtTime(depth, now, 0.03);
    this.under.gain.setTargetAtTime(1, now + seconds, 0.25);
  }
  /** Sets how loud a sound that runs all the time is. */
  loop(name: SoundName, gain: number, soft = 0.15) {
    let l = this.loops.get(name);
    if (!l) {
      const buffer = this.shelf.sounds.get(name);
      if (!buffer || gain < 0.005) return;
      l = this.run(buffer, this.under, this.ctx.currentTime);
      this.loops.set(name, l);
    }
    l.gain.gain.setTargetAtTime(gain, this.ctx.currentTime, soft);
  }
  private run(buffer: AudioBuffer, to: AudioNode, at: number): Playing {
    const from = this.ctx.createBufferSource();
    from.buffer = buffer;
    from.loop = true;
    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    from.connect(gain).connect(to);
    from.start(at);
    return { from, gain };
  }

  loud(volume: number) {
    this.musicOut.gain.setTargetAtTime(volume, this.ctx.currentTime, 0.1);
  }
  /** Changes the music at the next bar. The old piece rings out under the new one. */
  music(piece: Piece) {
    const buffer = this.shelf.sounds.get(`music-${piece}` satisfies SoundName);
    if (piece === this.piece || !buffer) return;
    const now = this.ctx.currentTime;
    const at = Math.max(now + 0.05, nextBar(this.piece, this.began, now + 0.05));
    const next = this.run(buffer, this.musicOut, at);
    // A strict piece starts on its first drum; a free one, or one out of silence, rises.
    const isHard = STRICT.has(piece) && !!this.piece;
    next.gain.gain.setValueAtTime(0, at);
    next.gain.gain.linearRampToValueAtTime(LOUD[piece] ?? 1, at + (isHard ? 0.02 : BAR));
    this.leave(at, STRICT.has(piece) ? 0.25 : 0.7);
    this.track = next;
    this.piece = piece;
    this.began = at;
  }
  /** Lets the music die away. */
  silence() {
    this.leave(this.ctx.currentTime, 0.5);
    this.piece = null;
  }
  private leave(at: number, soft: number) {
    if (!this.track) return;
    const { from, gain } = this.track;
    const now = this.ctx.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(gain.gain.value, now);
    gain.gain.setTargetAtTime(0, at, soft);
    from.stop(at + soft * 8);
    this.track = null;
  }
  /** A short figure. Over the music it waits for the next beat, and the music steps back. */
  accent(name: Accent) {
    const buffer = this.shelf.sounds.get(`music-${name}` satisfies SoundName);
    if (!buffer) return;
    const now = this.ctx.currentTime;
    const at = Math.max(now, nextBar(this.piece, this.began, now, BAR / 3));
    const gain = this.ctx.createGain();
    gain.connect(this.musicOut);
    const from = this.ctx.createBufferSource();
    from.buffer = buffer;
    from.connect(gain);
    from.start(at);
    if (this.track) {
      const g = this.track.gain.gain;
      g.setTargetAtTime(0.3, at, 0.04);
      g.setTargetAtTime((this.piece && LOUD[this.piece]) ?? 1, at + buffer.duration - 0.8, 0.3);
      return;
    }
    // Without music under it, it is the music, until the next piece begins.
    this.track = { from, gain };
  }
}
