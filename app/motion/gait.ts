// Animates a walk from principles. No keyframes are copied from an existing animation.
// Works on a leg of length 1 facing left. walk.ts then fits it to the real character.
import { readFileSync } from "node:fs";
import type { ChannelName, Part, Walk, WalkKey } from "../rigged/walk.ts";

const P = JSON.parse(readFileSync(new URL("../../prompts/walk-principles.json", import.meta.url), "utf8"));

export const SIZES = ["small", "average", "large"] as const;
export interface WalkSettings {
  size?: (typeof SIZES)[number];
  /** Multipliers: 1 is normal. */
  stride?: number; bounce?: number; armSwing?: number;
}
type Point = [phase: number, value: number];

const FPS = 24;
const round = (n: number) => Math.round(n * 1e5) / 1e5;

/** Smooth looping curve. Peaks and dips get flat tangents, so nothing overshoots. */
function smooth(points: Point[], frames: number): WalkKey[] {
  const f = points.map(([phase]) => Math.round(phase * frames));
  const v = points.map(([, value]) => value);
  const last = points.length - 1;
  const slope = (i: number) => (v[i + 1]! - v[i]!) / ((f[i + 1]! - f[i]!) / FPS);
  return points.map((_, i) => {
    const before = slope(i === 0 ? last - 1 : i - 1), after = slope(i === last ? 0 : i);
    // Harmonic mean keeps the curve between its keys.
    const speed = before * after <= 0 ? 0 : round((2 * before * after) / (before + after));
    const ease: [string, number, number] = ["bezier", speed, 100 / 3];
    return { f: f[i]!, v: round(v[i]!), in: ease, out: ease };
  });
}

export function createWalk({ size = "average", stride = 1, bounce = 1, armSwing = 1 }: WalkSettings = {}): Walk {
  const frames: number = P.framesPerCycle[size];
  const half = (P.stride.value * stride) / 2;
  const stretch: number = P.legStretch.value;

  // How far the hips must drop for the leg to reach a foot this far away.
  const dropFor = (reach: number) => 1 - Math.sqrt(stretch ** 2 - reach ** 2);
  const contact = dropFor(half);
  const down = contact * (1 + P.downDip.value * bounce);
  const passing = dropFor(0) + Math.max(0, 1 - bounce) * 0.5 * (contact - dropFor(0));
  const up = Math.max(dropFor(half / 2), passing);

  const channels: Walk["channels"] = [];
  const add = (part: Part, channel: ChannelName, keys: WalkKey[]) => channels.push({ part, channel, keys });

  // The body goes down and up once per step, so it repeats twice per cycle.
  add("torso", "y", smooth([[0, contact], [0.125, down], [0.25, passing], [0.375, up], [0.5, contact]], frames));
  add("torso", "rotation", smooth([[0, -P.lean.value - 0.8], [0.25, -P.lean.value + 0.8], [0.5, -P.lean.value - 0.8]], frames));
  const late: number = P.drag.value;
  add("head", "rotation", smooth([[late, P.lean.value + 1.5], [0.25 + late, P.lean.value - 1.5], [0.5 + late, P.lean.value + 1.5]], frames));

  for (const [side, start] of [["left", 0], ["right", -0.5]] as const) {
    const at = (points: Point[]): Point[] => points.map(([p, v]) => [p + start, v]);
    // Phase 0 to 0.5: planted, sliding back at a steady speed so it never skates. Then it swings forward.
    // Facing left, forward is negative X.
    const x = smooth(at([[0, -half], [0.5, half], [0.75, 0], [1, -half]]), frames);
    const slide = round((2 * half) / ((x[1]!.f - x[0]!.f) / FPS));
    x[0]!.out = ["linear", slide, 100 / 3];
    x[1]!.in = ["linear", slide, 100 / 3];
    const leg: Part = `${side}_leg`;
    const lift: number = P.footLift.value;
    add(leg, "x", x);
    add(leg, "y", smooth(at([[0, 0], [0.375, 0], [0.5, -lift * 0.4], [0.625, -lift], [0.75, -lift * 0.9], [0.875, -lift * 0.45], [1, 0]]), frames));
    const strike: number = P.heelStrike.value, push: number = P.pushOff.value;
    add(leg, "rotation", smooth(at([[0, strike], [0.125, 0], [0.375, 0], [0.5, -push], [0.625, -push * 1.6], [0.75, -push * 0.8], [0.875, strike * 0.4], [1, strike]]), frames));

    // Each arm is back while the leg on its side is forward.
    const arm: Part = `${side}_arm`;
    const swing = P.armSwing.value * armSwing;
    const bend: number = P.elbowBend.value;
    const wave = (lag: number, back: number, front: number) => smooth(at([[lag, back], [0.5 + lag, front], [1 + lag, back]]), frames);
    add(arm, "upper", wave(0, -swing, swing));
    add(arm, "lower", wave(late, bend * 0.6, bend * 1.4));
    add(arm, "hand", wave(late * 2, -8 * armSwing, 8 * armSwing));
    // For rigs whose arm control is a hand you move: swing it on an arc around the shoulder.
    const reach = 0.7 * Math.sin((swing * Math.PI) / 180);
    const rise = 0.7 * (1 - Math.cos((swing * Math.PI) / 180));
    add(arm, "x", wave(0, reach, -reach));
    add(arm, "y", smooth(at([[0, -rise], [0.25, 0], [0.5, -rise * 1.5], [0.75, 0], [1, -rise]]), frames));
  }
  return { fps: FPS, cycleFrames: frames, faces: "left", legLength: 1, channels };
}

/** Value of a looping curve at any frame, the way After Effects would draw it. */
export function sample(keys: WalkKey[], frame: number, fps: number): number {
  const first = keys[0]!.f, length = keys.at(-1)!.f - first;
  const f = first + ((((frame - first) % length) + length) % length);
  const i = Math.max(0, keys.findIndex((k) => k.f > f) - 1);
  const a = keys[i]!, b = keys[i + 1]!;
  const t = (f - a.f) / (b.f - a.f);
  if (a.out[0] === "linear" && b.in[0] === "linear") return a.v + (b.v - a.v) * t;
  const d = (b.f - a.f) / fps;
  const h = (p: number, q: number, r: number, s: number) => p * a.v + q * d * a.out[1] + r * b.v + s * d * b.in[1];
  return h(2 * t ** 3 - 3 * t ** 2 + 1, t ** 3 - 2 * t ** 2 + t, -2 * t ** 3 + 3 * t ** 2, t ** 3 - t ** 2);
}
