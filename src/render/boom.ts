import { Matrix4, Vector3 } from "three";
import { type Box, faceNormal } from "../sim/boxes";
import type { Fighter } from "../sim/fighter";

/** The stone the lens keeps out of. */
export interface Stony {
  giant?: { plates: readonly { box: Box; broken: boolean }[]; parts?: readonly Box[] };
  friends?: readonly { parts: readonly Box[] }[];
}

/** The lens needs this much air around it. The sculpted stone bulges a little out of its boxes. */
const AIR = 0.9;
/** Nearer than this to the hunter it never comes. */
const NEAREST = 2.6;
/** How close to the water the lens may come. */
const LOW = 0.6;
/** Seconds ahead in which stone that comes into the way is seen. */
const SOON = 0.3;
/** Fastest turn around the hunter in radians a second, and how quickly it gathers that speed. */
const TURN = 3.2;
const TURN_GAIN = 16;
/** Fastest change of distance, as a share of it a second, and how quickly it gathers that speed. */
const DRAW = 2.2;
const DRAW_GAIN = 12;
/** How much faster it moves when stone comes at the lens. */
const HURRY = 0.8;
/** How firmly the lens is drawn to its goal. */
const FIRM = 6;
/** Fastest the lens gives way to stone that presses on it, in metres a second. */
const GIVE = 14;
/** Further than this in one step, the hunter was set somewhere else. */
const ELSEWHERE = 30;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** The least air around the lens where it had to move for the hunter. */
const TIGHT = 0.3;
/** Air a place gets that lay inside stone. */
const CLEAR = 0.15;
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

/** One axis that travels to a goal with limited speed and acceleration. */
class Axis {
  x = 0;
  v = 0;
  go(off: number, most: number, gain: number, firm: number, dt: number, stop = gain) {
    // Slow enough to come to rest at the goal.
    const brake = Math.sqrt(2 * stop * 0.7 * Math.abs(off));
    const want = Math.sign(off) * Math.min(most, brake, Math.abs(off) * firm);
    const change = want - this.v;
    // It may always stop as hard as it may set off in a hurry, so it does not overshoot.
    const limit = (change * this.v < 0 ? stop : gain) * dt;
    this.v += clamp(change, -limit, limit);
    this.x += this.v * dt;
  }
}

const m = new Matrix4();
const N = 18;
/**
 * The boxes near the hunter, laid out flat for many quick questions: centre, three axes, half
 * sizes and speed.
 */
class Stones {
  private a = new Float64Array(N * 64);
  n = 0;
  private readonly holds: boolean[] = [];
  private add(b: Box, at: Vector3, reach: number) {
    const r = b.half.length() + reach;
    if (b.pos.distanceToSquared(at) > r * r) return;
    if ((this.n + 1) * N > this.a.length) {
      const more = new Float64Array(this.a.length * 2);
      more.set(this.a);
      this.a = more;
    }
    const e = m.makeRotationFromQuaternion(b.quat).elements;
    const a = this.a,
      o = this.n * N;
    a[o] = b.pos.x;
    a[o + 1] = b.pos.y;
    a[o + 2] = b.pos.z;
    a[o + 3] = e[0];
    a[o + 4] = e[1];
    a[o + 5] = e[2];
    a[o + 6] = e[4];
    a[o + 7] = e[5];
    a[o + 8] = e[6];
    a[o + 9] = e[8];
    a[o + 10] = e[9];
    a[o + 11] = e[10];
    a[o + 12] = b.half.x;
    a[o + 13] = b.half.y;
    a[o + 14] = b.half.z;
    const vx = (b.pos.x - b.prevPos.x) * 60,
      vy = (b.pos.y - b.prevPos.y) * 60,
      vz = (b.pos.z - b.prevPos.z) * 60;
    const k = Math.hypot(vx, vy, vz) > 80 ? 0 : 1;
    a[o + 15] = vx * k;
    a[o + 16] = vy * k;
    a[o + 17] = vz * k;
    this.holds[this.n] = this.gap(this.n++, at) < 0.05;
  }
  gather(world: Stony, at: Vector3, reach: number) {
    this.n = 0;
    for (const b of world.giant?.parts ?? []) this.add(b, at, reach);
    for (const p of world.giant?.plates ?? []) if (!p.broken) this.add(p.box, at, reach);
    for (const f of world.friends ?? []) for (const b of f.parts) this.add(b, at, reach);
  }
  /** Air between a point and one box. Below nothing inside. */
  gap(i: number, p: Vector3, t = 0) {
    const a = this.a,
      o = i * N;
    const x = p.x - a[o] - a[o + 15] * t,
      y = p.y - a[o + 1] - a[o + 16] * t,
      z = p.z - a[o + 2] - a[o + 17] * t;
    return Math.max(
      Math.abs(x * a[o + 3] + y * a[o + 4] + z * a[o + 5]) - a[o + 12],
      Math.abs(x * a[o + 6] + y * a[o + 7] + z * a[o + 8]) - a[o + 13],
      Math.abs(x * a[o + 9] + y * a[o + 10] + z * a[o + 11]) - a[o + 14],
    );
  }
  /** Air around a point. */
  air(p: Vector3, t = 0) {
    let least = Number.POSITIVE_INFINITY;
    for (let i = 0; i < this.n; i++) least = Math.min(least, this.gap(i, p, t));
    return least;
  }
  /** How far a ray runs free, up to `far`. Stone that holds the hunter does not count. */
  free(from: Vector3, d: Vector3, far: number, pad: number, t = 0) {
    const a = this.a;
    let best = far;
    for (let i = 0; i < this.n; i++) {
      if (this.holds[i]) continue;
      const o = i * N;
      const x = from.x - a[o] - a[o + 15] * t,
        y = from.y - a[o + 1] - a[o + 16] * t,
        z = from.z - a[o + 2] - a[o + 17] * t;
      let t0 = 0,
        t1 = best;
      let hit = true;
      for (let k = 0; k < 3; k++) {
        const j = o + 3 + k * 3;
        const p = x * a[j] + y * a[j + 1] + z * a[j + 2];
        const v = d.x * a[j] + d.y * a[j + 1] + d.z * a[j + 2];
        const h = a[o + 12 + k] + pad;
        if (Math.abs(v) < 1e-9) {
          if (Math.abs(p) > h) {
            hit = false;
            break;
          }
          continue;
        }
        let s = (-h - p) / v,
          e = (h - p) / v;
        if (s > e) {
          const t = s;
          s = e;
          e = t;
        }
        if (s > t0) t0 = s;
        if (e < t1) t1 = e;
        if (t0 > t1) {
          hit = false;
          break;
        }
      }
      if (!hit) continue;
      if (t0 <= 0 && pad > 0) {
        // Starting within the padding: only the stone itself counts.
        t0 = this.bare(o, x, y, z, d, best);
        if (t0 < 0) continue;
      }
      if (t0 < best) best = t0;
    }
    return best;
  }
  private bare(o: number, x: number, y: number, z: number, d: Vector3, far: number) {
    const a = this.a;
    let t0 = 0,
      t1 = far;
    for (let k = 0; k < 3; k++) {
      const j = o + 3 + k * 3;
      const p = x * a[j] + y * a[j + 1] + z * a[j + 2];
      const v = d.x * a[j] + d.y * a[j + 1] + d.z * a[j + 2];
      const h = a[o + 12 + k];
      if (Math.abs(v) < 1e-9) {
        if (Math.abs(p) > h) return -1;
        continue;
      }
      const s = (-h - p) / v,
        e = (h - p) / v;
      t0 = Math.max(t0, Math.min(s, e));
      t1 = Math.min(t1, Math.max(s, e));
      if (t0 > t1) return -1;
    }
    return t0;
  }
  /** The way out of whatever stone is nearer than `pad`, as long as the way is. */
  out(p: Vector3, pad: number, out: Vector3) {
    out.set(0, 0, 0);
    const a = this.a;
    for (let i = 0; i < this.n; i++) {
      const o = i * N;
      const x = p.x + out.x - a[o],
        y = p.y + out.y - a[o + 1],
        z = p.z + out.z - a[o + 2];
      let least = Number.POSITIVE_INFINITY,
        axis = -1,
        sign = 1;
      for (let k = 0; k < 3; k++) {
        const j = o + 3 + k * 3;
        const c = x * a[j] + y * a[j + 1] + z * a[j + 2];
        const depth = a[o + 12 + k] + pad - Math.abs(c);
        if (depth <= 0) {
          axis = -1;
          break;
        }
        const s = c < 0 ? -1 : 1;
        // Under a hand there is only the sea.
        const cost = depth + (a[j + 1] * s < -0.5 && p.y - depth < LOW + 0.5 ? 100 : 0);
        if (cost < least) {
          least = cost;
          axis = k;
          sign = s * depth;
        }
      }
      if (axis < 0) continue;
      const j = o + 3 + axis * 3;
      out.x += a[j] * sign;
      out.y += a[j + 1] * sign;
      out.z += a[j + 2] * sign;
    }
    return out;
  }
}

const dirOf = (yaw: number, pitch: number, out: Vector3) =>
  out.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
const yawOf = (d: Vector3) => Math.atan2(d.x, d.z);
const pitchOf = (d: Vector3) => Math.asin(clamp(d.y, -1, 1));

/** Other ways to look from, around the best one: turned sideways and lifted. */
const NEAR: (readonly [number, number])[] = [[0, 0]];
for (const lift of [0, 0.3, -0.25, 0.6])
  for (const turn of [0, 0.35, -0.35, 0.7, -0.7]) if (lift || turn) NEAR.push([turn, lift]);
const WIDE = [...NEAR];
for (const lift of [0, 0.4, -0.4, 0.8])
  for (const turn of [1.1, -1.1, 1.6, -1.6, 2.2, -2.2]) WIDE.push([turn, lift]);
/** Places near where the lens is, for when stone comes at it: turned, lifted, and how far. */
const ABOUT: (readonly [number, number, number])[] = [];
for (const k of [1, 0.8, 1.25, 0.62]) {
  ABOUT.push([0, 0, k]);
  for (const ring of [0.2, 0.4, 0.7, 1])
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      ABOUT.push([Math.cos(a) * ring, Math.sin(a) * ring, k]);
    }
}

const d = new Vector3(),
  p = new Vector3(),
  q = new Vector3(),
  soon = new Vector3(),
  push = new Vector3(),
  best = new Vector3();

/**
 * The arm that carries the lens around the hunter. Each step one goal is chosen around the hunter,
 * and the lens travels there with limited speed and acceleration, so that it never jumps. Stone
 * that will be in the way in a moment counts already. Stone that comes between lens and hunter
 * anyway hides the hunter for that moment, and their outline shows through.
 */
export class Boom {
  /** The point the arm turns about. */
  readonly at = new Vector3();
  /** Where the lens is. */
  readonly lens = new Vector3();
  /** How much the view is the one beside a wall, 0 to 1. */
  cling = 0;
  private readonly stones = new Stones();
  private readonly yaw = new Axis();
  private readonly pitch = new Axis();
  /** The logarithm of the distance, so that the size of the hunter changes evenly. */
  private readonly far = new Axis();
  private readonly speed = new Vector3();
  private readonly wall = new Vector3(0, 0, 1);
  private lookYaw = 0;
  private lookPitch = 0;
  private way: readonly number[] = NEAR[0];
  private goalYaw = 0;
  private goalPitch = 0;
  private goalFar = 8;
  private score = 0;
  private isNew = true;

  get distance() {
    return Math.exp(this.far.x);
  }

  /**
   * `want` is the distance it likes, `least` the nearest it chooses to come while there is air
   * further out. `clings` lets it take the open side of a wall the hunter holds.
   */
  follow(
    world: Stony,
    me: Fighter,
    look: Vector3,
    want: number,
    least: number,
    clings: boolean,
    dt: number,
  ) {
    const { at, stones, yaw, pitch, far } = this;
    const chest = q.copy(me.pos).setY(me.pos.y + 1.3);
    // Straight up or down the look has no heading of its own.
    const lookYaw = Math.hypot(look.x, look.z) < 0.05 && !this.isNew ? this.lookYaw : yawOf(look),
      lookPitch = pitchOf(look);
    if (chest.distanceTo(at) > ELSEWHERE) this.isNew = true;
    const on = clings && me.state === "climb" && me.on && me.vel.length() < 16 ? me.on : null;
    if (on) faceNormal(on.face, on.box, this.wall);

    if (this.isNew) {
      this.speed.set(0, 0, 0);
      this.cling = on ? 1 : 0;
    } else {
      this.cling += ((on ? 1 : 0) - this.cling) * (1 - Math.exp(-5 * dt));
      this.speed.lerp(me.vel, 1 - Math.exp(-10 * dt));
      // The hand on the camera turns the arm at once.
      const share = 1 - this.cling;
      yaw.x += wrap(lookYaw - this.lookYaw) * share;
      pitch.x -= (lookPitch - this.lookPitch) * share;
    }
    this.lookYaw = lookYaw;
    this.lookPitch = lookPitch;
    at.copy(chest);
    stones.gather(world, at, 30);
    this.foresee(me);

    // The best way: behind the hunter, a little above. Beside a wall, on its open side.
    dirOf(lookYaw + Math.PI, -lookPitch, best);
    if (on) {
      const isTop = this.wall.y > 0.55;
      const into = best.dot(this.wall);
      const open = isTop ? 0.45 : 0.55;
      if (into < open) best.addScaledVector(this.wall, open - into).normalize();
      if (!isTop) best.y = clamp(best.y + 0.05, -0.35, 0.5);
      best.normalize();
    }
    let bp = pitchOf(best);
    if (!on) bp += Math.atan2(1 + (me.on?.face.axis === 1 && me.on.face.sign > 0 ? 3.6 : 0), want);
    const hurry = this.choose(yawOf(best), clamp(bp, -1.2, 1.25), want, least, !!on);

    if (this.isNew) {
      this.isNew = false;
      yaw.x = this.goalYaw;
      pitch.x = this.goalPitch;
      far.x = Math.log(this.goalFar);
      yaw.v = pitch.v = far.v = 0;
    } else {
      const h = 1 + hurry * HURRY,
        all = (1 + HURRY) ** 2;
      const turn = TURN * h,
        gain = TURN_GAIN * h * h,
        firm = FIRM * h;
      yaw.go(wrap(this.goalYaw - yaw.x), turn, gain, firm, dt, TURN_GAIN * all);
      pitch.go(this.goalPitch - pitch.x, turn, gain, firm, dt, TURN_GAIN * all);
      const off = Math.log(this.goalFar) - far.x;
      far.go(
        off,
        DRAW * h * (off < 0 || hurry ? 1 : 0.6),
        DRAW_GAIN * h * h,
        firm,
        dt,
        DRAW_GAIN * all,
      );
    }
    yaw.x = wrap(yaw.x);
    pitch.x = clamp(pitch.x, -1.4, 1.4);
    this.place();
    this.give(dt);
  }

  /** Where the hunter will be: carried along by what they hold, or on along their flight. */
  private foresee(me: Fighter) {
    const { at } = this;
    if (me.on) {
      me.on.box.velocityAt(me.on.box.toLocal(at, soon), 1 / 60, d);
      if (d.length() > 80) d.set(0, 0, 0);
      soon.copy(at).addScaledVector(d, SOON).addScaledVector(this.speed, SOON);
      return;
    }
    soon.copy(at).addScaledVector(this.speed, SOON);
    const ahead = soon.distanceTo(at);
    if (ahead < 0.1) return;
    d.subVectors(soon, at).divideScalar(ahead);
    const run = this.stones.free(at, d, ahead, 0.3);
    if (run < ahead) soon.copy(at).addScaledVector(d, Math.max(0, run - 0.5));
  }

  private place() {
    dirOf(this.yaw.x, this.pitch.x, d);
    this.lens.copy(this.at).addScaledVector(d, this.distance);
    if (this.lens.y < LOW) this.lens.y = LOW;
  }

  /** Air the lens has at this place now and a moment on. */
  private airAt(y: number, pi: number, r: number) {
    dirOf(y, pi, d);
    p.copy(this.at).addScaledVector(d, r);
    if (p.y < LOW - 0.05) return -1;
    const now = this.stones.air(p);
    p.copy(this.at).lerp(soon, 0.5).addScaledVector(d, r);
    return Math.min(now, this.stones.air(p, SOON / 2) + 0.3);
  }

  /** Air a little later at `r` along the way just asked about. */
  private later(r: number) {
    p.copy(soon).addScaledVector(d, r);
    return this.stones.air(p, SOON) + 0.5;
  }

  private offer(score: number, y: number, pi: number, r: number) {
    if (score <= this.score) return false;
    this.score = score;
    this.goalYaw = y;
    this.goalPitch = pi;
    this.goalFar = r;
    return true;
  }

  /** Chooses the goal. Returns how pressing it is, 0 to 1. */
  private choose(by: number, bp: number, want: number, least: number, clings: boolean) {
    const { stones, at } = this;
    const y0 = this.yaw.x,
      p0 = this.pitch.x,
      r0 = this.distance;
    // The lowest the arm may point and stay above the water.
    const low = Math.asin(clamp((LOW - at.y) / want, -1, 1));
    const here = this.isNew ? AIR * 2 : this.airAt(y0, p0, r0);
    const pressed = here < AIR;
    this.score = Number.NEGATIVE_INFINITY;
    const keep = this.way;
    let waits = false;
    for (const way of clings ? WIDE : NEAR) {
      const [turn, lift] = way;
      const y = by + turn;
      const pi = clamp(Math.max(bp + lift, low), -1.3, 1.3);
      let s = -Math.abs(turn) * 5 - Math.abs(pi - bp) * 5 + (way === keep ? 3 : 0);
      if (way === NEAR[0]) s += 1.5;
      if (s < this.score) continue;
      dirOf(y, pi, d);
      if (clings) s -= Math.max(0, 0.25 - d.dot(this.wall)) * 20;
      const now = stones.free(at, d, want + 0.6, 0.5);
      const then = stones.free(soon, d, want + 0.6, 0.5, SOON);
      const room = Math.min(want, Math.min(now, (now + then) / 2) - 0.6);
      let reach = want,
        blocked = false;
      if (room < want) {
        reach = Math.max(Math.min(least, want), room);
        s -= (1 - Math.max(0, room) / want) * 16;
      }
      if (room < reach || pressed) {
        const air = this.airAt(y, pi, reach);
        if (air < AIR) s -= 12 + 6 * (AIR - air);
      }
      if (!this.isNew) {
        const dy = wrap(y - y0),
          dp = pi - p0;
        const span = Math.hypot(dy, dp);
        s -= span * (pressed ? 5 : 2);
        if (pressed) s -= Math.abs(Math.log(reach / r0)) * 5;
        if (span > 0.4) {
          dirOf(y0 + dy / 2, p0 + dp / 2, d);
          p.copy(at).addScaledVector(d, (r0 + reach) / 2);
          if (stones.air(p) < 0.3) {
            s -= 6;
            blocked = true;
          }
        }
      }
      if (this.offer(s, y, pi, reach)) {
        this.way = way;
        waits = blocked;
      }
    }
    if (!pressed) {
      // Stone between here and there: turn first and go out after, where that way is free.
      if (waits && this.goalFar > r0) {
        const dy = wrap(this.goalYaw - y0);
        dirOf(y0 + dy / 2, (p0 + this.goalPitch) / 2, d);
        if (stones.air(p.copy(at).addScaledVector(d, r0)) > 0.3) this.goalFar = r0;
      }
      return 0;
    }
    // Stone comes at the lens: places close by count too.
    const gy = this.goalYaw,
      gp = this.goalPitch;
    for (const [turn, lift, k] of ABOUT) {
      const r = clamp(r0 * k, NEAREST + 0.2, Math.max(want, r0));
      const y = y0 + turn,
        pi = clamp(p0 + lift, -1.3, 1.3);
      const cost =
        14 +
        Math.hypot(turn, lift) * 5 +
        Math.abs(Math.log(r / r0)) * 6 +
        Math.hypot(wrap(y - gy), pi - gp) +
        (clings ? 0 : Math.max(0, Math.hypot(wrap(y - by), pi - bp) - 0.8) * 12);
      if (-cost < this.score) continue;
      // A place that stone will take a moment later is no refuge.
      const air = Math.min(this.airAt(y, pi, r), this.later(r));
      this.offer(-cost - (air < AIR ? 12 + 6 * (AIR - air) : 0), y, pi, r);
    }
    return here < 0.4 ? 1 : 0.5;
  }

  /** A place has too little air around it for the lens. */
  isTight(at: Vector3) {
    return this.stones.air(at) < TIGHT;
  }

  /**
   * How far from the hunter the lens may stand on this way. 0 where there is no place for it.
   */
  room(from: Vector3, way: Vector3, far: number) {
    const { stones } = this;
    let r = stones.free(from, way, far + 0.1, TIGHT) - 0.1;
    // Stone that holds the hunter stops no way, but the lens may not stand in it either.
    for (; r > 0.8; r *= 0.8)
      if (stones.air(push.copy(from).addScaledVector(way, r)) >= TIGHT) return r;
    return 0;
  }

  /** The same a moment later, when the stone and the hunter have moved on. Further in counts as free. */
  roomSoon(from: Vector3, way: Vector3, far: number) {
    push.copy(from).add(soon).sub(this.at);
    const r = this.stones.free(push, way, far + 0.1, TIGHT, SOON) - 0.1;
    return r < NEAREST ? far : r;
  }

  /** Moves a place that lies just inside stone out of it, by less than `deep`, never into the water. */
  clear(at: Vector3, deep: number) {
    if (this.stones.air(at) >= CLEAR) return;
    this.stones.out(at, CLEAR, push);
    if (push.length() < deep && at.y + push.y >= LOW) at.add(push);
  }

  /** Goes on from here: something else had to move the lens. */
  take(to: Vector3) {
    p.subVectors(to, this.at);
    const r = p.length();
    p.divideScalar(r || 1);
    this.yaw.x = yawOf(p);
    this.pitch.x = clamp(pitchOf(p), -1.4, 1.4);
    this.far.x = Math.log(Math.max(NEAREST, r));
  }

  /** Stone that touches the lens moves it aside, no faster than the arm travels. */
  private give(dt: number) {
    const { stones, lens, at } = this;
    const pad = AIR * 0.7;
    if (stones.air(lens) >= pad) return;
    stones.out(lens, pad, push);
    const depth = push.length();
    if (depth < 1e-4) return;
    const most = GIVE * dt;
    if (depth > most) push.multiplyScalar(most / depth);
    p.copy(lens).add(push).sub(at);
    const r = p.length();
    const was = this.distance;
    const step = 2.4 * dt;
    const now = clamp(r, Math.max(NEAREST, was * (1 - step)), was * (1 + step));
    p.divideScalar(r || 1);
    this.yaw.x = yawOf(p);
    this.pitch.x = clamp(pitchOf(p), -1.4, 1.4);
    this.far.x = Math.log(now);
    this.place();
  }
}
