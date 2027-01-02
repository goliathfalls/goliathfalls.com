import { PerspectiveCamera, Vector2, Vector3 } from "three";
import { type Box, faceNormal } from "../sim/boxes";
import type { Fighter } from "../sim/fighter";
import { Giant, type Plate } from "../sim/giant";
import { Keelpicker } from "../sim/keelpicker";
import type { World } from "../sim/world";
import { Boom } from "./boom";
import { UP } from "./shapes";

const v = new Vector3();
const w = new Vector3();
const back = new Vector3();
const right = new Vector3();
const chest = new Vector3();
const body = new Vector3();
const spot = new Vector3();
const turned = new Vector3();
const goalFix = new Vector2();
const aimAt = new Vector3();

/**
 * The least turn, from `x` and `y` on, of a view at heading `ly` and tilt `lp` that brings the
 * direction `v` inside a frame that reaches `rx` sideways and `ry` up and down, as angles. `ox` is
 * how far round `v` lies from that view.
 */
function within(
  v: Vector3,
  ly: number,
  lp: number,
  ox: number,
  rx: number,
  ry: number,
  out: Vector2,
  x = 0,
  y = 0,
) {
  // Far off, start near enough for the frame to be found.
  if (Math.abs(ox - x) > 1.4) x = ox - Math.sign(ox - x) * 1.4;
  for (let i = 0; i < 4; i++) {
    const h = ly + x,
      t = Math.max(-1.45, Math.min(1.45, lp + y));
    const ch = Math.cos(h),
      sh = Math.sin(h),
      ct = Math.cos(t),
      st = Math.sin(t);
    const flat = v.x * sh + v.z * ch;
    const ahead = flat * ct + v.y * st;
    const left = v.x * ch - v.z * sh;
    const up = v.y * ct - flat * st;
    const ax = Math.atan2(left, ahead),
      ay = Math.atan2(up, Math.max(1e-3, ahead));
    const ex = ax - Math.max(-rx, Math.min(rx, ax)),
      ey = ay - Math.max(-ry, Math.min(ry, ay));
    if (Math.abs(ex) + Math.abs(ey) < 1e-4) break;
    x += ex / Math.max(0.4, ct);
    y += ey;
  }
  return out.set(x, y);
}

/** The lens needs this much air around it. The sculpted stone bulges a little out of its boxes. */
const LENS = 0.9;
/** A hand or foot this close to the view already makes the camera move in, before it arrives. */
const SOON = 2.4;
/** Other ways around the hunter when the view straight from behind is blocked: sideways, upward. */
const WAYS = [
  [0.4, 0],
  [-0.4, 0],
  [0.7, 0.05],
  [-0.7, 0.05],
  [0, 0.3],
  [0.45, 0.3],
  [-0.45, 0.3],
] as const;
/** How close to the water the lens may come. */
const LOW = 0.6;
/** The picture gets wider, up to this angle, before the hunter leaves it. */
const WIDEST = 84;
/** Looking up steeply from the ground, where the lens cannot go lower. */
const WIDEST_LOW = 92;
const deg = Math.PI / 180;
/**
 * The middle 80% of the picture, in which the middle of the drawn hunter stays. The body swings
 * around what the arm follows: it hangs, curls up and turns head first. So a ball is kept inside,
 * not a point. Its centre lies this far above the feet, and the drawn middle never leaves it.
 */
const MIDDLE = 0.8;
const WAIST = 0.8;
const ROOM = 0.75;
/** The fastest the view turns by itself, for the hunter and the hook together, in radians a second. */
const SWIFT = 54 * deg;
/** Seconds the hand has to rest before anything but the hand turns the view. */
const REST = 0.6;
/** The fastest the lens comes closer for that, in metres a second, and how close. */
const PULL = 45;
const CLOSEST = 1.2;
/** The fastest it moves at all, as seen from the hunter. Further in one step is another place. */
const FASTEST = 46;
const ELSEWHERE = 25;
/** Near the hunter it is slower: the most of its distance it covers in a second. */
const EVEN = 9;
/** The share of the picture that holds the hunter's waist when stone pushes the lens. */
const HELD = 0.4;
/** How deep in stone it may lie to be moved out of it, in metres, and how deep to be so at once. */
const DEEP = 1;
const SKIN = 0.3;
/** The fastest the picture gets wider to hold the hunter, in degrees a second. */
const WIDEN = 700;
/** Metres from the waist at which the middle of the drawn hunter may lie, when they crouch or hang. */
const LIMBS = 0.8;
/** Metres from the waist at which it lies while they fly upright. */
const BODY = 0.4;
/** Seconds the lens waits for stone to pass. */
const PATIENCE = 0.12;
/** And the fastest it goes back out. */
const AWAY = 20;
/** The frame that holds the hunter is never made for a lens nearer than this. */
const FITS_FROM = 1.2;
/** With this much room behind the hunter the lens stays where it is. */
const ROOMY = 5;
/** Places in the picture the hunter may have, as shares of the frame that keeps them inside. */
const GRID = [0, -0.35, 0.35, -0.7, 0.7, -1, 1];
/** The fastest the lens moves aside for that, in metres a second. */
const ASIDE = 26;
/** How far, as an angle, the hunter moves over in the picture for a place with room. */
const WORTH = 4;
/** The most of the picture's height the hunter takes while it can still get wider. */
const TALLEST = 0.37;
/** And their share at which the picture counts as wide enough when the lens looks for room. */
const SEARCH = 0.185;
const hookAt = new Vector3();
const framed = new Vector3();
const upward = new Vector3();
const base = new Vector3();
const side = new Vector3();
const framedAt = new Vector3();
/**
 * The share of the picture in which hunter and hook both stay. The lens aims a little inside it,
 * because it follows with a delay.
 */
const KEEP = 0.8;
const LEAD = 0.9;
/** The most the lens turns toward the hook. */
const TOWARD = 0.5;
/** Seconds in which it eases over, and back once the hook is let go. */
const EASE = 0.14;
const LET_GO = 0.6;

/** How far up the frame reaches `x` to the side, where it reaches `y` in the middle. The picture is flat. */
const corner = (x: number, y: number) => Math.atan(Math.tan(y) * Math.cos(x));

/**
 * How far the picture has to reach, a metre ahead, for the whole hunter, whose waist is `far` ahead
 * and `off` from the middle.
 */
const reaches = (off: number, far: number) =>
  Math.tan(
    Math.min(1.4, Math.atan(off / far) + Math.asin(Math.min(0.9, LIMBS / Math.hypot(off, far)))),
  ) / MIDDLE;

/** The widest angle from the middle of the picture at which the ball around the hunter fits. */
const roomy = (half: number, far: number) =>
  Math.max(0, Math.atan(half * MIDDLE) - Math.asin(Math.min(1, ROOM / far)));

/** The way from the hunter to a lens that sees them `x` to the right of its view and `y` above. */
const toward = (view: Vector3, x: number, y: number, out: Vector3) =>
  out
    .copy(view)
    .addScaledVector(side, Math.tan(x))
    .addScaledVector(upward, Math.tan(y) / Math.cos(x))
    .normalize()
    .negate();

/** Eases `at` toward `to` without a jolt: it gathers speed and comes to rest. */
function glide(
  at: { x: number; v: number },
  to: number,
  time: number,
  dt: number,
  most = Number.POSITIVE_INFINITY,
) {
  const o = 2 / time;
  to = at.x + Math.max(-most * time, Math.min(most * time, to - at.x));
  const k = o * dt;
  const fall = 1 / (1 + k + 0.48 * k * k + 0.235 * k * k * k);
  const off = at.x - to;
  const push = (at.v + o * off) * dt;
  at.v = (at.v - o * push) * fall;
  at.x = to + (off + push) * fall;
}

/**
 * Where the computer player looks while hanging from a plate: straight into it, a little from the
 * side, with open air behind. Nothing turns the look of a person.
 */
function besidePlate(me: Fighter, out: Vector3): Vector3 | null {
  const h = me.hook;
  if (me.state !== "tether" || !h?.hanging || !h.plate) return null;
  h.plate.outward(me.pos, out);
  return out.negate().applyAxisAngle(UP, 0.2).setY(0.16).normalize();
}

/** Clinging to cut: look into the face you hold, a little from the side and from above. */
function intoFace(me: Fighter, out: Vector3) {
  if (!me.on) return null;
  faceNormal(me.on.face, me.on.box, out);
  if (out.y > 0.55) return null;
  if (Math.hypot(out.x, out.z) < 0.3) return null;
  const down = Math.max(-0.5, Math.min(0.1, -out.y * 0.6 - 0.12));
  return out.setY(0).normalize().negate().applyAxisAngle(UP, 0.35).setY(down).normalize();
}

/** As steep as the camera looks up when nobody steers it. Steeper, and the hunter is lost below. */
const STEEP = 15 * deg;

/**
 * Where the camera looks while the computer plays: at what the hunter pulls, else at the giant.
 * `out` starts as the last direction, which decides when the target is straight overhead.
 */
export function watchLook(world: World, me: Fighter, out: Vector3) {
  const last = w.copy(out).setY(0).normalize();
  const g = world.giant;
  if (besidePlate(me, out)) return out;
  if (g.isDirect && world.outcome === "fighting") {
    const isRunning = Math.hypot(me.vel.x, me.vel.z) > 14;
    if (me.state === "climb" && me.on && !isRunning) {
      if (intoFace(me, out)) return out;
      // On top of a part: on toward the body, looking down at the fight.
      out.copy(g.torso.pos).sub(me.pos).setY(0);
      if (out.length() < 12) out.copy(last);
      return out.normalize().setY(-0.3).normalize();
    }
    if (me.state === "air" && (me.moves.act || me.moves.isFleeing) && me.cut) {
      out.copy(me.cut.plate.box.pos).sub(me.pos);
      const pitch = Math.max(-0.5, Math.min(0.3, out.y / (out.length() || 1)));
      out.setY(0);
      if (out.length() < 3) out.copy(last);
      return out.normalize().setY(pitch).normalize();
    }
  }
  if (!me.hook?.plate && me.state !== "ground" && Math.hypot(me.vel.x, me.vel.z) > 14) {
    // In flight, look where it goes, with the giant at the side of the picture.
    v.copy(g.torso.pos).sub(me.pos).setY(0).normalize();
    out.copy(me.vel).setY(0).normalize().addScaledVector(v, 0.45).normalize();
    return out.setY(0.06).normalize();
  }
  if (g instanceof Giant && me.on && g.ramp(me.on.box))
    out.copy(g.plates[4 + g.attackSide].box.pos).sub(me.pos);
  else if (me.onGiant) return out.set(0.95, 0.12, -0.8).normalize();
  else if (me.state === "tether" && me.hook) me.hook.box.toWorld(me.hook.local, out).sub(me.pos);
  else out.copy(g instanceof Keelpicker ? g.hub : g.torso.pos).sub(me.pos);
  const pitch = Math.min(STEEP, Math.atan2(out.y, Math.hypot(out.x, out.z)));
  out.setY(0);
  // Right under it the direction would spin with every step, so stay with the last one.
  if (out.length() < 12) out.copy(last);
  return out.normalize().multiplyScalar(Math.cos(pitch)).setY(Math.sin(pitch));
}

/** What the camera must not enter. The battle outside and the hall inside both offer this. */
export type Solid = Pick<World, "aimAt" | "touching"> & {
  giant?: { plates: Plate[]; parts?: Box[]; isDirect?: boolean };
  friends?: readonly { parts: readonly Box[] }[];
  outcome?: string;
  /** The ground of the halls inside. */
  floorAt?(x: number, z: number, y: number): number;
};

/** The stone or the armour that is closer than `air` to this point. */
export function near(world: Solid, p: Vector3, air: number): Box | null {
  const part = world.touching(p, air);
  if (part) return part;
  for (const { box, broken } of world.giant?.plates ?? []) {
    if (broken) continue;
    const at = box.toLocal(p, w);
    if (
      Math.abs(at.x) < box.half.x + air &&
      Math.abs(at.y) < box.half.y + air &&
      Math.abs(at.z) < box.half.z + air
    )
      return box;
  }
  return null;
}

/**
 * Follows the player from behind and stays out of the giant. Outside, one arm carries the lens.
 * The halls inside, whose walls are no boxes, keep the older way of following.
 */
export class ChaseCamera {
  readonly lens = new PerspectiveCamera(62, 1, 0.3, 2600);
  private readonly eyeAt = new Vector3();
  private want = 7;
  /** Extra height while you stand on a part, so its edge does not hide you. */
  private lift = 0;
  /** The way around the hunter that it is turning to, and where it is now. */
  private readonly goal = { side: 0, up: 0 };
  private side = 0;
  private up = 0;
  /** What is really used. It moves in before something arrives and eases back out after. */
  private distance = 7;
  /** How long the hunter has been under a foot or a hand, in seconds. */
  private covered = 0;
  private shake = 0;
  /** People who ask their system for less motion get no widening with speed and hardly any shake. */
  private readonly isCalm =
    globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

  /** How far the lens has swung out to the open side of what the hunter clings to, 0 to 1. */
  private cling = 0;
  private isDirect = false;
  /** Where the lens really points. It differs from the look only when swung out to see the hunter. */
  readonly seen = new Vector3(0, 0, -1);
  get isSwung() {
    return this.cling > 0.01;
  }
  /** Where the cable holds, when the picture knows better than the rules. */
  tether: Vector3 | null | undefined = undefined;
  /** Seconds since the player turned the view. Their hand always wins. */
  idle = Number.POSITIVE_INFINITY;
  /** How far the lens is turned toward the hook: sideways and up. */
  private readonly lean = { x: { x: 0, v: 0 }, y: { x: 0, v: 0 } };
  /**
   * Where the aim lies in the picture while the lens is turned toward the hook, -1 to 1. Turning
   * is only picture: what the player aims at and steers by stays.
   */
  readonly shift = new Vector2();

  /** The point the lens looks at from where it stands. */
  private ahead(look: Vector3, out: Vector3) {
    return out.copy(this.lens.position).addScaledVector(look, 60);
  }

  private beyond(look: Vector3, out: Vector3) {
    return out
      .copy(chest)
      .setY(chest.y + 1)
      .addScaledVector(right, 1.1)
      .addScaledVector(look, 60);
  }

  /**
   * Turns the lens toward the hook when it would leave the middle of the picture, never so far
   * that the hunter does. While the player turns the view it stays as it is.
   */
  private frame(me: Fighter, look: Vector3, dt: number) {
    const { lens, lean } = this;
    let at = this.tether;
    if (at === undefined)
      at = me.hook && me.state !== "climb" ? me.hook.box.toWorld(me.hook.local, hookAt) : null;
    const isFree = this.idle > REST;
    const holds = !!at && isFree && me.state !== "climb" && me.state !== "ground";
    let x = 0,
      y = 0;
    if (isFree && (holds || Math.abs(lean.x.x) + Math.abs(lean.y.x) > 1e-4)) {
      base.subVectors(this.ahead(look, base), lens.position).normalize();
      side.crossVectors(base, UP).normalize();
      upward.crossVectors(side, base);
      const full = Math.tan((lens.fov * deg) / 2);
      const tall = full * KEEP * LEAD;
      const rx = Math.atan(tall * lens.aspect),
        ry = Math.atan(tall);
      const to = hookAt.subVectors(body, lens.position);
      const far = to.length();
      const near = Math.max(0.3, to.dot(base));
      const hx = Math.atan2(to.dot(side), near),
        hy = Math.atan2(to.dot(upward), near);
      const mx = roomy(full * lens.aspect, far),
        my = roomy(full, far);
      const sx = mx * LEAD,
        sy = my * LEAD;
      if (holds && at) {
        to.subVectors(at, lens.position);
        const deep = to.dot(base);
        const ax = Math.atan2(to.dot(side), deep),
          ay = Math.atan2(to.dot(upward), Math.max(1e-3, deep));
        // Far behind, turning after it would only lose the way ahead.
        const fade = 1 - Math.min(1, Math.max(0, (Math.abs(ax) - 1.6) / 0.8));
        x = Math.sign(ax) * Math.min(TOWARD, Math.max(0, Math.abs(ax) - rx)) * fade;
        y = Math.sign(ay) * Math.min(TOWARD, Math.max(0, Math.abs(ay) - ry)) * fade;
        x = x > 0 ? Math.max(0, Math.min(x, hx + sx)) : Math.min(0, Math.max(x, hx - sx));
        y = y > 0 ? Math.max(0, Math.min(y, hy + sy)) : Math.min(0, Math.max(y, hy - sy));
      }
      const time = holds ? EASE : LET_GO;
      glide(lean.x, x, time, dt, SWIFT);
      glide(lean.y, y, time, dt, SWIFT);
    }
    if (Math.abs(lean.x.x) + Math.abs(lean.y.x) < 1e-4) return look;
    framed.copy(look).applyAxisAngle(UP, -lean.x.x);
    // Never over the top.
    const steep = Math.asin(Math.max(-1, Math.min(1, framed.y)));
    const lift = Math.max(Math.min(0, -1.4 - steep), Math.min(Math.max(0, 1.4 - steep), lean.y.x));
    framed.applyAxisAngle(upward.crossVectors(framed, UP).normalize(), lift);
    return framed.normalize();
  }

  private readonly boom = new Boom();
  /** How far the view is turned away from the look to keep the hunter in the picture. */
  private readonly fix = { x: { x: 0, v: 0 }, y: { x: 0, v: 0 } };

  /** Up or down tilt of the look a step ago. */
  private tilt = 0;
  /** Where the hunter stands in the picture, as angles, while the lens moves for them. */
  private readonly spare = new Vector2();
  private isSpare = false;
  /** Height of the middle of the drawn hunter over their feet. */
  private waist = 1;
  /** Seconds for which stone has been between the lens and the hunter. */
  private cut = 0;
  /** Where the lens stood a step ago, seen from the hunter: right, up and ahead. */
  private readonly stood = new Vector3();
  /** How far back stone lets the lens be, where it had to move for the hunter. */
  private reach = 99;
  /** How far from the hunter the lens was a step ago. */
  private off = 0;
  /** The angle of view that holds the hunter, in degrees. */
  private fits = 0;

  private ride(world: Solid, me: Fighter, look: Vector3, dt: number) {
    const { lens, boom, fix } = this;
    const hanging = me.state === "tether" && me.hook?.hanging;
    const flies = me.state === "air" || me.state === "swing" || me.state === "zip";
    const rush =
      flies || me.state === "climb" ? Math.min(1, Math.max(0, me.vel.length() - 14) / 50) : 0;
    this.isDirect = !!world.giant?.isDirect;
    const fights = this.isDirect && world.outcome === "fighting";
    const calm = me.dodge > 0 ? 68 : 62 + (this.isCalm ? 0 : rush * 14);
    const usual = Math.max(this.fits, calm);
    // First of all, so that everything below reckons with the picture that is drawn.
    lens.fov +=
      (usual - lens.fov) * (1 - Math.exp(-(usual > lens.fov && this.fits > 62 ? 25 : 7) * dt));
    lens.updateProjectionMatrix();
    const over = Math.asin(Math.min(1, look.y)) - 36 * deg;
    // The distance at which the hunter takes this share of the picture's height.
    const tall = Math.tan((lens.fov * deg) / 2);
    const sized = (share: number) => 0.9 / (share * tall);
    let far = hanging
      ? sized(0.13)
      : fights && me.state === "climb"
        ? 11
        : flies
          ? 8
          : me.onGiant
            ? 11
            : me.hook
              ? 8.5
              : 7.5;
    // Looking up steeply: come close and low, so the hunter still stands in front of the sky.
    if (over > 0 && !me.onGiant) far = Math.min(far, Math.max(3, 0.7 / Math.tan(over)));
    // The hunter takes between an eighth and a quarter of the picture's height.
    far = Math.min(far, sized(0.125));
    const asked = look;
    boom.follow(world, me, look, far, Math.min(far, sized(0.24)), fights, dt);
    this.cling = boom.cling;
    chest.copy(boom.at);
    lens.position.copy(boom.lens);

    // Turn toward the hunter only as far as needed to keep them inside the frame.
    // Flying, the drawn hunter hangs higher than while clinging to a wall.
    // Landing from a dive they curl up low at once.
    const curls = me.state === "climb" && me.moves.act?.move === "dive";
    const middle = curls ? 0.4 : me.state === "climb" ? 0.75 : 1;
    this.waist += (middle - this.waist) * (1 - Math.exp((curls ? -40 : -10) * dt));
    body.copy(chest).setY(me.pos.y + this.waist);
    v.subVectors(body, lens.position);
    const away = v.length();
    v.divideScalar(away);
    const most = 0.78 - 0.25 * this.cling;
    const ly = Math.atan2(look.x, look.z),
      lp = Math.asin(Math.max(-1, Math.min(1, look.y)));
    const raw = Math.atan2(v.x, v.z) - ly;
    // Unwrapped around where the view is, so that it never flips from one side to the other.
    const ox = fix.x.x + Math.atan2(Math.sin(raw - fix.x.x), Math.cos(raw - fix.x.x));
    const rx = roomy(tall * lens.aspect, away),
      ry = roomy(tall, away);
    const sx = Math.min(Math.atan(tall * lens.aspect * most), rx * LEAD),
      sy = Math.min(Math.atan(tall * most), ry * LEAD);
    within(v, ly, lp, ox, sx, sy, goalFix);
    const { lean } = this;
    const fixX = fix.x.x,
      fixY = fix.y.x,
      leanX = lean.x.x,
      leanY = lean.y.x;
    /** What of the turn only undoes what the hand did, so that the view stands still. */
    let stood = 0;
    // Only the hand turns the view while it moves and a moment after. Then this may, slowly.
    if (this.idle > REST) {
      glide(fix.x, goalFix.x, 0.3, dt, SWIFT);
      glide(fix.y, goalFix.y, 0.3, dt, SWIFT);
    } else fix.x.v = fix.y.v = lean.x.v = lean.y.v = 0;
    // On the ground the lens can go no lower. So looking up, the view stops where the hunter would
    // leave it below, and the crosshair goes on alone. It stands still for that, it does not turn.
    const rose = lp - this.tilt;
    this.tilt = lp;
    if (Math.abs(rose) < 1) {
      const off = goalFix.y - fixY;
      const most = Math.max(0, off < 0 ? rose : -rose);
      const free = off < 0 || this.idle > REST ? SWIFT * dt : 0;
      if (off < 0 ? me.state === "ground" : fixY < 0) {
        fix.y.x = fixY + Math.max(-most - free, Math.min(most + free, off));
        stood = Math.sign(off) * Math.min(most, Math.abs(fix.y.x - fixY));
      }
    }
    const isFixed = Math.abs(fix.x.x) + Math.abs(fix.y.x) > 1e-3;
    const ny = ly + fix.x.x,
      np = Math.max(-1.45, Math.min(1.45, lp + fix.y.x));
    if (isFixed)
      look = turned.set(Math.sin(ny) * Math.cos(np), Math.sin(np), Math.cos(ny) * Math.cos(np));
    this.seen.copy(look);
    this.shift.set(0, 0);
    // Beside a wall the aim follows the view. Elsewhere the crosshair shows where the aim lies.
    this.ahead(this.isSwung ? look : asked, aimAt);
    right.copy(look).cross(UP).normalize();
    const turnedTo = this.frame(me, look, dt);
    // Both together never turn faster than one of them may.
    const all = Math.hypot(
      fix.x.x - fixX + leanX - lean.x.x,
      fix.y.x - fixY - stood + lean.y.x - leanY,
    );
    const share = Math.min(1, (SWIFT * dt) / (all || 1));
    if (share < 1) {
      lean.x.x = leanX + (lean.x.x - leanX) * share;
      lean.y.x = leanY + (lean.y.x - leanY) * share;
      fix.x.x = fixX + (fix.x.x - fixX) * share;
      fix.y.x = fixY + stood + (fix.y.x - fixY - stood) * share;
    }
    if (Math.abs(fix.x.x) > Math.PI) fix.x.x -= Math.sign(fix.x.x) * Math.PI * 2;
    this.hold(turnedTo, tall, Math.tan((calm * deg) / 2), me.state === "climb", dt);
    const isTurned = turnedTo !== look || (isFixed && !this.isSwung);
    this.shake = Math.max(0, this.shake - dt * 1.9);
    const s = this.shake * this.shake;
    lens.position.x += (Math.random() - 0.5) * s;
    lens.position.y += (Math.random() - 0.5) * s;
    lens.lookAt(this.ahead(turnedTo, w));
    if (isTurned) {
      lens.updateMatrixWorld();
      aimAt.project(lens);
      this.shift.set(
        Math.max(-0.95, Math.min(0.95, aimAt.x)),
        Math.max(-0.95, Math.min(0.95, aimAt.y)),
      );
    }
    lens.rotateZ((Math.random() - 0.5) * s * 0.03);
  }

  /**
   * Moves the lens around the hunter when they would leave the frame, whose upper edge is `tall`
   * from its middle, a metre ahead. The view does not turn for that.
   */
  private hold(view: Vector3, tall: number, calm: number, isHeld: boolean, dt: number) {
    const { lens, boom } = this;
    side.crossVectors(view, UP).normalize();
    upward.crossVectors(side, view);
    w.subVectors(body, lens.position);
    const far = w.length();
    const ahead = w.dot(view);
    const ax = Math.atan2(w.dot(side), ahead),
      ay = Math.atan2(w.dot(upward), Math.hypot(ahead, w.dot(side)));
    // The picture is only as wide as the distance asks for. Did its present width count, the hunter
    // would move further out in a wide one, and that would make it wider still.
    const half = (at: number) => Math.min(tall, Math.max(calm, 0.9 / (SEARCH * at)));
    // Whether they leave it is judged by where the arm has the lens. Judged by a lens that came
    // nearer, where the hunter takes more of the picture, it would never get away again.
    const isOut =
      Math.abs(ax) > roomy(half(far) * lens.aspect, far) ||
      Math.abs(ay) > corner(ax, roomy(half(far), far));
    const near = Math.min(far, Math.max(FITS_FROM, this.reach));
    const rx = roomy(half(near) * lens.aspect, near),
      ry = roomy(half(near), near);
    const x = Math.max(-rx, Math.min(rx, ax)),
      high = corner(x, ry),
      y = Math.max(-high, Math.min(high, ay));
    const { spare } = this;
    const isMoved = isOut || this.isSpare || (isHeld && boom.isTight(lens.position));
    let free = far;
    if (isMoved) {
      // Where stone is in the way there, the hunter may stand elsewhere in the picture.
      const enough = Math.min(far, ROOMY);
      const px = this.isSpare ? spare.x : x,
        py = this.isSpare ? spare.y : y;
      let gx = x,
        gy = y;
      let mx = rx,
        my = ry;
      if (boom.room(body, toward(view, x, y, w), far) < enough) {
        // Who clings to a wall stays, so the lens has the time to go where there is more room. In
        // flight the hunter would be out of the picture on the way there.
        const widest = isHeld ? enough : near;
        let best = Number.NEGATIVE_INFINITY;
        for (const i of GRID)
          for (const k of GRID) {
            const cx = i * roomy(half(widest) * lens.aspect, widest),
              cy = k * corner(cx, roomy(half(widest), widest));
            const room = Math.min(enough, boom.room(body, toward(view, cx, cy, w), far));
            // Each place is judged by the lens that would stand there: near by, the hunter takes
            // more of the picture and does not fit so far out.
            const there = Math.min(widest, Math.max(FITS_FROM, room));
            const nx = roomy(half(there) * lens.aspect, there),
              ny = roomy(half(there), there);
            if (Math.abs(cx) > nx + 0.01 || Math.abs(cy) > corner(cx, ny) + 0.01) continue;
            const score =
              (WORTH * room) / enough - Math.hypot(cx - x, cy - y) - Math.hypot(cx - px, cy - py);
            if (score <= best) continue;
            best = score;
            gx = cx;
            gy = cy;
            mx = Math.max(rx, nx);
            my = Math.max(ry, ny);
          }
      }
      // It wanders there from where the hunter stood a step ago, and never leaves the frame.
      const share = Math.min(1, (ASIDE * dt) / near / (Math.hypot(gx - px, gy - py) || 1));
      spare.x = Math.max(-mx, Math.min(mx, px + (gx - px) * share));
      const top = corner(spare.x, my);
      spare.y = Math.max(-top, Math.min(top, py + (gy - py) * share));
      this.isSpare = Math.hypot(spare.x - ax, spare.y - ay) > 0.01;
      toward(view, spare.x, spare.y, w);
      // Stone that is about to come in between counts already, so the lens is there before it.
      free = Math.min(boom.room(body, w, far), boom.roomSoon(body, w, far));
    } else {
      w.normalize().negate();
      if (this.reach < far) free = boom.room(body, w, far);
    }
    // Beside a wall, stone that only sweeps past between the two takes a moment. The lens waits out
    // there, where the outline shows through, instead of diving through the stone and back.
    const isCut = isHeld && free < Math.min(this.off, far) - 1;
    this.cut = isCut ? this.cut + dt : 0;
    if (isCut && this.cut < PATIENCE)
      for (const k of [1, 0.85, 1.2, 0.7, 1.5, 2]) {
        if (boom.isTight(spot.copy(body).addScaledVector(w, this.off * k))) continue;
        free = this.off * k;
        break;
      }
    // Looking up from the ground it comes close and low instead of losing the hunter below.
    const deep = body.y - LOW;
    if (isOut && w.y < 0 && -w.y * free > deep) free = deep / -w.y;
    // The arm shortens at once where the ground cuts it off. The lens takes its time.
    const last = Math.min(this.reach, isMoved ? Math.max(far, this.off) : far);
    this.reach = Math.max(
      CLOSEST,
      last - Math.min(PULL, EVEN * last) * dt,
      Math.min(free, last + Math.min(4 * last, AWAY) * dt + 0.01),
    );
    if (isMoved || this.reach < far) {
      lens.position.copy(body).addScaledVector(w, this.reach);
      if (lens.position.y < LOW) {
        // Along the ground then, as far from the hunter as it would have been below it.
        const flat = Math.hypot(w.x, w.z) || 1;
        const out = Math.sqrt(Math.max(0, this.reach ** 2 - deep ** 2)) / flat;
        lens.position.set(body.x + w.x * out, LOW, body.z + w.z * out);
      }
      boom.take(spot.copy(body).addScaledVector(w, far));
    }
    // Just inside stone the lens moves out of it, as long as that keeps the hunter in the frame.
    boom.clear(spot.copy(lens.position), DEEP);
    w.subVectors(body, spot);
    const before = w.dot(view) * tall * HELD;
    if (Math.abs(w.dot(side)) < before * lens.aspect && Math.abs(w.dot(upward)) < before)
      lens.position.copy(spot);
    // All of it together never moves the lens faster than this, seen from the hunter and along with
    // the view. So whatever stone does, there is no cut.
    const { stood } = this;
    w.subVectors(lens.position, body);
    framedAt.set(w.dot(side), w.dot(upward), w.dot(view));
    const gone = framedAt.distanceTo(stood);
    const most = Math.min(FASTEST, EVEN * this.off) * dt;
    if (this.off && gone > most && gone < ELSEWHERE) {
      framedAt.lerpVectors(stood, framedAt, most / gone);
      // Only the edge of the widest picture goes before that.
      const edge = Math.tan((WIDEST_LOW * deg) / 2) * MIDDLE * lens.aspect * -framedAt.z - BODY;
      if (edge > 0) framedAt.x = Math.max(-edge, Math.min(edge, framedAt.x));
      lens.position
        .copy(body)
        .addScaledVector(side, framedAt.x)
        .addScaledVector(upward, framedAt.y)
        .addScaledVector(view, framedAt.z);
      lens.position.y = Math.max(LOW, lens.position.y);
    }
    // Where that limit leaves it in the skin of the stone, it takes the short way out of it, as long
    // as the whole hunter stays in the frame.
    boom.clear(spot.copy(lens.position), SKIN);
    w.subVectors(body, spot);
    const on = w.dot(view);
    if (
      on > 0.3 &&
      reaches(Math.abs(w.dot(upward)), on) < tall &&
      reaches(Math.abs(w.dot(side)), on) < tall * lens.aspect
    )
      lens.position.copy(spot);
    w.subVectors(lens.position, body);
    stood.set(w.dot(side), w.dot(upward), w.dot(view));
    this.off = lens.position.distanceTo(body);
    // What the ground still takes from the picture below, a wider one gives back.
    w.subVectors(body, lens.position);
    const straight = Math.max(0.3, w.dot(view));
    const below = reaches(Math.abs(w.dot(upward)), straight);
    const beside = reaches(Math.abs(w.dot(side)), straight) / lens.aspect;
    // And where stone leaves the lens little room, a wider one keeps the hunter at their size.
    const large = 0.9 / (TALLEST * this.off);
    this.fits = Math.min(WIDEST_LOW, (2 * Math.atan(Math.max(below, beside, large))) / deg);
    // The frame itself does not wait for the next step.
    const held = Math.min(WIDEST_LOW, (2 * Math.atan(Math.max(below, beside))) / deg);
    if (held > lens.fov) {
      lens.fov = Math.min(held, lens.fov + WIDEN * dt);
      lens.updateProjectionMatrix();
    }
  }

  bump(amount: number, max = 1.5) {
    if (this.isCalm && this.isDirect) return;
    // Of several hits the strongest counts. They never add up.
    this.shake = Math.max(this.shake, Math.min(max, amount * (this.isCalm ? 0.25 : 1)));
  }

  /**
   * Where the lens is at this distance. Close by it looks over the shoulder, further out from
   * above it. Looking up at a giant it stays low over the water instead of sinking into it.
   */
  private place(side: number, up: number, d: number, out: Vector3) {
    out.copy(back).applyAxisAngle(UP, side);
    out.y += up;
    out.normalize().multiplyScalar(d).add(chest);
    out.addScaledVector(right, 1.1 * Math.min(1, d / 2.5));
    const low = Math.min(out.y, chest.y - 0.4);
    out.y += (1 + this.lift) * Math.min(1, d / 4);
    out.y = Math.max(out.y, low, LOW);
    return out;
  }

  /** How far back it can go this way with free air all along. */
  private room(world: Solid, side: number, up: number, air: number) {
    const step = 0.4;
    for (let d = 0.4; d < this.want; d += step) {
      // Beside a foot the hunter has less air than that, so the first steps ask for less.
      const need = Math.min(air, 0.15 + d * 0.25);
      if (near(world, this.place(side, up, d, spot), need)) return d - step;
    }
    return this.want;
  }

  /** The hunter lies under a foot or a hand. Go out to where the whole thing can be seen. */
  private outside(world: Solid, side: number, up: number) {
    for (let d = 5; d < 34; d += 1)
      if (
        !near(world, this.place(side, up, d, spot), 2) &&
        !near(world, this.place(side, up, d - 3, spot), 0.5)
      )
        return d;
    return 34;
  }

  /** Turn to the way with the most air. Straight behind is best for aiming, so it wins ties. */
  private choose(rate: (side: number, up: number) => number, enough: number, dt: number) {
    let best = Math.min(enough, rate(0, 0)) + (this.goal.side || this.goal.up ? 0 : 0.8);
    let side = 0;
    let up = 0;
    if (best < enough)
      for (const way of WAYS) {
        const same = way[0] === this.goal.side && way[1] === this.goal.up;
        const score =
          Math.min(enough, rate(way[0], way[1])) -
          Math.abs(way[0]) * 1.5 -
          way[1] * 3 +
          (same ? 0.8 : 0);
        if (score <= best) continue;
        best = score;
        side = way[0];
        up = way[1];
      }
    this.goal.side = side;
    this.goal.up = up;
    const ease = 1 - Math.exp(-6 * dt);
    this.side += (side - this.side) * ease;
    this.up += (up - this.up) * ease;
  }

  follow(world: Solid, me: Fighter, look: Vector3, dt: number) {
    if (world.giant?.parts) this.ride(world, me, look, dt);
    else this.trail(world, me, look, dt);
  }

  private trail(world: Solid, me: Fighter, look: Vector3, dt: number) {
    const lens = this.lens;
    const hanging = me.state === "tether" && me.hook?.hanging;
    const flies = me.state === "air" || me.state === "swing" || me.state === "zip";
    // 0 up to a fast run, 1 in the fastest flight.
    const rush =
      flies || me.state === "climb" ? Math.min(1, Math.max(0, me.vel.length() - 14) / 50) : 0;
    const far = hanging ? 19 : flies ? 7.5 : me.onGiant ? 11 : me.hook ? 8.5 : 7.5;
    this.want += (far - this.want) * (1 - Math.exp(-4 * dt));
    const onTop = me.state === "climb" && me.on?.face.axis === 1 && me.on.face.sign > 0;
    this.lift += ((onTop ? 3.6 : 0) - this.lift) * (1 - Math.exp(-4 * dt));
    v.copy(me.pos).setY(me.pos.y + 1.3);
    const under = !me.on && !!near(world, v, 0);
    this.covered = under ? this.covered + dt : 0;
    if (me.on) v.addScaledVector(faceNormal(me.on.face, me.on.box, w), 0.9);
    if (this.eyeAt.distanceTo(v) > 30) this.eyeAt.copy(v);
    // At speed it has to keep up, or the hunter shrinks to a dot far ahead.
    this.eyeAt.lerp(v, 1 - Math.exp(-(20 + rush * 30) * dt));
    // Up on a hand in one step: following smoothly would lead through the stone.
    if (near(world, this.eyeAt, 0.3) && !near(world, v, 0.3)) this.eyeAt.copy(v);
    chest.copy(this.eyeAt);
    // Looking up steeply: come close and low, so the hunter still stands in front of the sky.
    const over = Math.asin(Math.min(1, look.y)) - 36 * deg;
    if (over > 0 && !me.onGiant)
      this.want = Math.min(this.want, Math.max(1.8, 0.7 / Math.tan(over)));
    right.copy(look).cross(UP).normalize();
    back.copy(look).negate();

    if (under && (me.state === "down" || this.covered > 0.4)) {
      this.choose((side, up) => 40 - this.outside(world, side, up), 35, dt);
      const out = this.outside(world, this.side, this.up);
      this.distance += (out - this.distance) * (1 - Math.exp(-4 * dt));
    } else {
      this.choose((side, up) => this.room(world, side, up, LENS), this.want * 0.6, dt);
      // A defender is no wall: the lens stays where it is, and they pass before it.
      let hard = this.room(world, this.side, this.up, LENS);
      // Flying past a corner takes a moment. Stay out here, where the outline shows through the
      // stone, instead of diving into the coat and back.
      if (me.state !== "ground" && me.state !== "down" && hard < 2)
        for (let more = 0; more < 15; more += 1.5) {
          const stay = Math.max(3, this.distance) + more;
          if (near(world, this.place(this.side, this.up, stay, spot), LENS)) continue;
          hard = stay;
          break;
        }
      const soon = Math.max(Math.min(hard, 4.5), this.room(world, this.side, this.up, SOON));
      const rate = soon < this.distance ? 9 : 5;
      this.distance += (Math.min(hard, soon) - this.distance) * (1 - Math.exp(-rate * dt));
      this.distance = Math.min(this.distance, hard);
    }
    this.place(this.side, this.up, Math.max(0.4, this.distance), lens.position);
    // Pressed against the stone from every side. Any air is better than a view from within.
    const inside = near(world, lens.position, 0.3);
    if (inside) {
      const local = inside.toLocal(lens.position, v.clone());
      let least = Number.POSITIVE_INFINITY;
      // Out through the nearest side, but never down: under a hand there is only the sea.
      for (const axis of [0, 1, 2] as const)
        for (const sign of [1, -1]) {
          const half = inside.half.getComponent(axis);
          const way = half + 0.5 - sign * local.getComponent(axis);
          if (way >= least) continue;
          inside.toWorld(w.copy(local).setComponent(axis, sign * (half + 0.5)), spot);
          if (spot.y < LOW) continue;
          least = way;
          lens.position.copy(spot);
        }
    }
    lens.position.y = Math.max(LOW, lens.position.y);
    this.seen.copy(look);

    // Widen the picture until the hunter fits. The crosshair stays exactly where you aim.
    // A raised floor lifts the lens afterwards, so it is the lifted one that has to hold them.
    const floor = world.floorAt?.(lens.position.x, lens.position.z, Infinity) ?? 0;
    v.copy(chest).sub(lens.position);
    v.y = chest.y - 1.3 + WAIST - Math.max(lens.position.y, floor + 0.48);
    const ahead = Math.max(0.3, v.dot(look));
    const beside = Math.abs(v.dot(right)) / ahead / lens.aspect;
    const below = Math.abs(v.dot(w.copy(right).cross(look))) / ahead;
    const fits = (2 * Math.atan(Math.max(beside, below) / 0.8)) / deg;
    const usual = me.dodge > 0 ? 68 : 62 + (this.isCalm ? 0 : rush * 14);
    const fov = Math.min(WIDEST, Math.max(usual, fits));
    lens.fov += (fov - lens.fov) * (1 - Math.exp(-7 * dt));
    lens.updateProjectionMatrix();

    this.shake = Math.max(0, this.shake - dt * 1.9);
    const s = this.shake * this.shake;
    lens.position.x += (Math.random() - 0.5) * s;
    lens.position.y += (Math.random() - 0.5) * s;
    lens.lookAt(this.beyond(look, w));
    lens.rotateZ((Math.random() - 0.5) * s * 0.03);
  }
}
