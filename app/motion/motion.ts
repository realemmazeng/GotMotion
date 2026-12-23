// Motion plans: Claude decides how a character moves, and this file checks that the motion is physically possible.
// Code never chooses the motion. It turns a plan into poses, fixes small slips (feet in the floor, moves a little too fast), and rejects what would break.
import { walkPoses, type Pose, type Recipe } from "../cutting/cutout.ts";
import type { XY } from "../cutting/ai-shapes.ts";

export interface MotionKey {
  /** When, from 0 (start) to 1 (end of the action). */
  at: number;
  /** How far the body rises, as a fraction of leg length. Negative sinks it. */
  lift?: number;
  /** Degrees each part turns from how it is drawn, clockwise, on top of its parent's turn. Left-out parts keep their last angle. */
  angles?: Record<string, number>;
  /** Which drawing a part shows from this key on. Its own name brings back the normal one. Left out: no change. */
  swaps?: Record<string, string>;
}
export interface MotionPlan {
  action: string;
  /** Length of the action at 24 fps. */
  frames: number;
  /** True for something that repeats, like a wave. False for something done once, like a jump. */
  loop: boolean;
  keys: MotionKey[];
}

const RAD = Math.PI / 180;
/** Clockwise angle of a bone from hanging straight down, as After Effects measures rotation. */
const hang = (a: XY, b: XY) => Math.atan2(a[0] - b[0], b[1] - a[1]) / RAD;
const length = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const turn = ([x, y]: XY, deg: number): XY => [x * Math.cos(deg * RAD) - y * Math.sin(deg * RAD), x * Math.sin(deg * RAD) + y * Math.cos(deg * RAD)];
/** Eases in and out, so moves start and stop softly. */
const ease = (t: number) => (1 - Math.cos(Math.PI * t)) / 2;

/** Leg length, the body's resting height, and which way each knee bends, all measured from the drawing. */
export function measure(r: Recipe) {
  const part = (name: string) => r.parts.find((p) => p.name === name);
  const thigh = part("Near Thigh"), shin = part("Near Shin"), foot = part("Near Foot");
  const reach = thigh && shin && foot
    ? Math.hypot(thigh.joint[0] - shin.at[0], thigh.joint[1] - shin.at[1]) + Math.hypot(shin.joint[0] - foot.at[0], shin.joint[1] - foot.at[1])
    : 100;
  // The regular walk bends the knees the natural way, so its shin angles show which sign is a forward bend.
  const knee = Math.sign(walkPoses(r).poses.reduce((sum, p) => sum + (p.angles["Near Shin"] ?? 0), 0)) || 1;
  return { reach, restY: part("Torso")!.at[1], knee };
}

/** Where a point drawn on a part ends up in a pose. Same maths as the test pictures and After Effects. */
export function placeOf(r: Recipe, pose: Pose, name: string, point: XY): XY {
  const p = r.parts.find((x) => x.name === name)!;
  const [x, y] = turn([point[0] - p.joint[0], point[1] - p.joint[1]], pose.angles[name] ?? 0);
  const local: XY = [x + p.at[0], y + (p.parent ? p.at[1] : pose.bodyY)];
  return p.parent ? placeOf(r, pose, p.parent, local) : local;
}

/** How far a part has turned in total, including everything it hangs from. */
function totalTurn(r: Recipe, pose: Pose, name: string | null): number {
  const p = name ? r.parts.find((x) => x.name === name) : undefined;
  return p ? (pose.angles[p.name] ?? 0) + totalTurn(r, pose, p.parent) : 0;
}

/** Turns the thigh and shin so the ankle lands on target, with the knee bending the natural way. Same maths as the regular walk. */
function reachFor(r: Recipe, pose: Pose, side: string, target: XY, knee: number): void {
  const part = (n: string) => r.parts.find((x) => x.name === `${side} ${n}`)!;
  const thigh = part("Thigh"), shin = part("Shin"), foot = part("Foot");
  const upper = length(thigh.joint, shin.at), lower = length(shin.joint, foot.at);
  const thighRest = hang(thigh.joint, shin.at), shinRest = hang(shin.joint, foot.at);
  const footTurn = totalTurn(r, pose, foot.name), above = totalTurn(r, pose, thigh.parent);
  const top = placeOf(r, pose, thigh.name, thigh.joint);
  const d = Math.min(length(top, target), (upper + lower) * 0.9999);
  const open = Math.acos(Math.max(-1, Math.min(1, (upper ** 2 + d ** 2 - lower ** 2) / (2 * upper * d)))) / RAD;
  // Try both ways the knee could point, and keep the natural one.
  for (const way of [1, -1]) {
    const bone = hang(top, target) + open * way;
    const kneeAt: XY = [top[0] - Math.sin(bone * RAD) * upper, top[1] + Math.cos(bone * RAD) * upper];
    const thighTurn = bone - thighRest, shinTurn = hang(kneeAt, target) - shinRest;
    if ((shinTurn - thighTurn) * knee < -1e-6) continue;
    pose.angles[thigh.name] = thighTurn - above;
    pose.angles[shin.name] = shinTurn - thighTurn;
    // The foot keeps the angle the plan gave it on screen.
    pose.angles[foot.name] = footTurn - shinTurn;
    return;
  }
}

/** The fastest a part may turn between two frames, in degrees. */
const FASTEST = 40;

/** Gives moves that are too fast the extra frames they need. Everything else keeps its timing. */
export function giveTime(r: Recipe, plan: MotionPlan): MotionPlan {
  const names = r.parts.filter((p) => !p.swap).map((p) => p.name), last: Record<string, number> = {};
  const angles = plan.keys.map((k) => Object.fromEntries(names.map((n) => [n, last[n] = k.angles?.[n] ?? last[n] ?? 0])));
  const stops = [...plan.keys.map((k) => k.at), 1];
  if (plan.loop) angles.push(angles[0]!);
  const spans = plan.keys.map((_, i) => {
    const now = (stops[i + 1]! - stops[i]!) * plan.frames, to = angles[i + 1];
    const most = to ? Math.max(...names.map((n) => Math.abs(to[n]! - angles[i]![n]!))) : 0;
    // Easing is quickest in the middle, at pi / 2 times the average speed.
    return Math.max(now, most > FASTEST ? (most * Math.PI) / 2 / (FASTEST - 1) : 0);
  });
  const total = spans.reduce((a, b) => a + b, 0);
  if (total <= plan.frames + 1e-6) return plan;
  let at = 0;
  return { ...plan, frames: Math.ceil(total), keys: plan.keys.map((k, i) => { const key = { ...k, at: at / total }; at += spans[i]!; return key; }) };
}

/** Every frame of a plan, in the same pose format as the regular walk. */
export function planPoses(r: Recipe, plan: MotionPlan): { frames: number; fps: number; poses: Pose[] } {
  const { reach, restY, knee } = measure(r);
  const names = r.parts.filter((p) => !p.swap).map((p) => p.name);
  const used = r.parts.filter((p) => p.swap && plan.keys.some((k) => k.swaps?.[p.swap!] === p.name));
  // Fill in left-out angles, so every key has every part.
  const full = plan.keys.map((k) => ({ at: k.at, lift: k.lift ?? 0, angles: { ...k.angles }, swaps: { ...k.swaps } }));
  full.forEach((k, i) => { k.swaps = { ...full[i - 1]?.swaps, ...k.swaps }; });
  for (const name of names) {
    let last = 0;
    for (const k of full) last = k.angles[name] ??= last;
  }
  // A loop ends where it began. A one-time action holds its last pose.
  const keys = plan.loop ? [...full, { ...full[0]!, at: 1 }] : full;
  // Where each ankle is at each key, and whether that foot is on the floor there.
  const sides = ["Near", "Far"].filter((s) => ["Thigh", "Shin", "Foot"].every((n) => names.includes(`${s} ${n}`)));
  const rest: Pose = { frame: 0, bodyY: restY, angles: {} };
  const ankle = (pose: Pose, side: string) => placeOf(r, pose, `${side} Foot`, r.parts.find((p) => p.name === `${side} Foot`)!.joint);
  // A key that pushes a foot into the floor gets that knee bent instead.
  for (const k of keys) for (const side of sides) {
    const pose: Pose = { frame: 0, bodyY: restY - k.lift * reach, angles: k.angles }, at = ankle(pose, side), floor = ankle(rest, side)[1];
    if (at[1] - floor > reach * 0.03) reachFor(r, pose, side, [at[0], floor], knee);
  }
  const ankles = keys.map((k) => Object.fromEntries(sides.map((side) => {
    const at = ankle({ frame: 0, bodyY: restY - k.lift * reach, angles: k.angles }, side);
    return [side, { at, down: Math.abs(at[1] - ankle(rest, side)[1]) < reach * 0.03 }];
  })));
  const poses: Pose[] = [];
  for (let frame = 0; frame <= plan.frames; frame++) {
    const t = frame / plan.frames;
    const next = keys.findIndex((k) => k.at >= t);
    const b = keys[next === -1 ? keys.length - 1 : next]!, a = keys[Math.max(0, next - 1)]!;
    const mix = next <= 0 || b.at === a.at ? 1 : ease((t - a.at) / (b.at - a.at));
    const between = (from: number, to: number) => from + (to - from) * mix;
    const pose: Pose = {
      frame,
      bodyY: restY - between(a.lift, b.lift) * reach,
      angles: Object.fromEntries(names.map((n) => [n, between(a.angles[n]!, b.angles[n]!)])),
    };
    // A foot on the floor at both keys stays planted in between, instead of dipping as the angles blend.
    const from = ankles[keys.indexOf(a)]!, to = ankles[keys.indexOf(b)]!;
    for (const side of sides) {
      if (a === b || !from[side]!.down || !to[side]!.down) {
        const at = ankle(pose, side), floor = ankle(rest, side)[1];
        if (at[1] - floor > reach * 0.03) reachFor(r, pose, side, [at[0], floor], knee);
        continue;
      }
      const target: XY = [between(from[side]!.at[0], to[side]!.at[0]), between(from[side]!.at[1], to[side]!.at[1])];
      // Only step in when the foot would really move. Otherwise legs drawn straight would get a slight bend.
      const now = ankle(pose, side);
      if (Math.hypot(now[0] - target[0], now[1] - target[1]) > reach * 0.005) reachFor(r, pose, side, target, knee);
    }
    // Rounding hides tiny leftovers from the leg maths. "|| 0" turns -0 into 0.
    for (const n of names) pose.angles[n] = Math.round(pose.angles[n]! * 1000) / 1000 || 0;
    if (used.length) {
      // A drawing changes all at once, at its key. Spare drawings turn with the part they replace.
      const now = keys.findLast((k) => k.at <= t + 1e-9) ?? keys[0]!;
      pose.swaps = Object.fromEntries(Object.entries(now.swaps).filter(([part, drawing]) => part !== drawing));
      for (const p of used) pose.angles[p.name] = pose.angles[p.swap!]! + (p.turn ?? 0);
    }
    poses.push(pose);
  }
  return { frames: plan.frames, fps: 24, poses };
}

/** Everything that would break the animation. An empty list means it is safe to show. */
export function checkPlan(r: Recipe, plan: MotionPlan): string[] {
  const problems: string[] = [];
  const names = new Set(r.parts.filter((p) => !p.swap).map((p) => p.name));
  if (!Number.isInteger(plan.frames) || plan.frames < 6 || plan.frames > 240) problems.push("frames must be a whole number from 6 to 240.");
  if (!plan.keys.length) problems.push("Add at least one key.");
  if (plan.keys[0] && plan.keys[0].at !== 0) problems.push("The first key must be at 0.");
  plan.keys.forEach((k, i) => {
    if (k.at < 0 || k.at > 1) problems.push(`Key ${i + 1}: at must be from 0 to 1.`);
    if (i && k.at <= plan.keys[i - 1]!.at) problems.push(`Key ${i + 1}: keys must go forward in time.`);
    for (const [name, angle] of Object.entries(k.angles ?? {})) {
      if (!names.has(name)) problems.push(`Key ${i + 1}: there is no part called "${name}". Parts: ${[...names].join(", ")}.`);
      else if (Math.abs(angle) > 270) problems.push(`Key ${i + 1}: ${name} turns ${angle}°. Keep turns within 270°.`);
    }
    for (const [part, drawing] of Object.entries(k.swaps ?? {})) {
      const choices = [part, ...r.parts.filter((p) => p.swap === part).map((p) => p.name)];
      if (choices.length < 2) problems.push(`Key ${i + 1}: "${part}" has no other drawings to swap to.`);
      else if (!choices.includes(drawing)) problems.push(`Key ${i + 1}: "${part}" can't become "${drawing}". Choose from: ${choices.join(", ")}.`);
    }
    if (k.lift !== undefined && Math.abs(k.lift) > 2) problems.push(`Key ${i + 1}: lift ${k.lift} is more than twice the leg length.`);
  });
  if (problems.length) return problems;

  const { reach, knee } = measure(r);
  const { poses } = planPoses(r, plan);
  const rest = { frame: 0, bodyY: measure(r).restY, angles: {} };
  const seen = new Set<string>();
  const once = (kind: string, text: string) => { if (!seen.has(kind)) { seen.add(kind); problems.push(text); } };
  for (const side of ["Near", "Far"]) {
    if (!names.has(`${side} Foot`)) continue;
    const ankle = r.parts.find((p) => p.name === `${side} Foot`)!.joint;
    const floor = placeOf(r, rest, `${side} Foot`, ankle)[1];
    for (const pose of poses) {
      const sink = placeOf(r, pose, `${side} Foot`, ankle)[1] - floor;
      if (sink > reach * 0.03) once(`floor ${side}`, `The ${side.toLowerCase()} foot goes through the floor around frame ${pose.frame}. When the body sinks, bend the knee and turn the thigh to keep the foot on the ground.`);
      if ((pose.angles[`${side} Shin`] ?? 0) * knee < -8) once(`knee ${side}`, `The ${side.toLowerCase()} knee bends backwards around frame ${pose.frame}. Turn ${side} Shin the other way.`);
    }
  }
  poses.slice(1).forEach((pose, i) => {
    for (const [name, angle] of Object.entries(pose.angles)) {
      if (names.has(name) && Math.abs(angle - poses[i]!.angles[name]!) > FASTEST) once(`snap ${name}`, `${name} snaps more than 40° in one frame around frame ${pose.frame}. Give it more time or add a key in between.`);
    }
  });
  return problems;
}
