// Fits a walk to a still character. Only plans: nothing here touches After Effects.
import type { KeySpec, Layer, Op } from "../after-effects/ae.ts";
import { DUIK_IK, EFFECTS, findProp, label, TRANSFORM, vector, words, type Match, type Role } from "./rig.ts";

export type Part = Exclude<Role, "hips">;
export type ChannelName = "x" | "y" | "rotation" | "upper" | "lower" | "hand";
/** v is an offset from the rest pose. Ease is [type, speed per second, influence]. */
export interface WalkKey { f: number; v: number; in: [string, number, number]; out: [string, number, number] }
export interface Walk {
  fps: number; cycleFrames: number; faces: "left" | "right"; legLength: number;
  channels: { part: Part; channel: ChannelName; keys: WalkKey[] }[];
}

export const PATHS: Record<ChannelName, string[]> = {
  x: [TRANSFORM, "ADBE Position_0"],
  y: [TRANSFORM, "ADBE Position_1"],
  rotation: [TRANSFORM, "ADBE Rotate Z"],
  upper: [EFFECTS, DUIK_IK, `${DUIK_IK}-0011`],
  lower: [EFFECTS, DUIK_IK, `${DUIK_IK}-0012`],
  hand: [EFFECTS, DUIK_IK, `${DUIK_IK}-0013`],
};
const POSITION = [TRANSFORM, "ADBE Position"];
const IK_SWITCH = [EFFECTS, DUIK_IK, `${DUIK_IK}-0001`];
const LOOP = "loopOut('cycle')";

/** What one property or parent link looks like before and after the change. */
export interface Check { layer: number; path: string[]; before: unknown; after: KeySpec[] | number }
export interface Plan {
  forward: Op[]; inverse: Op[]; checks: Check[];
  parents: { layer: number; after: number }[];
  changes: string[]; skipped: string[];
}

/** Where a layer sits in the comp. Handles no parent, or the torso as parent. */
function height(layer: Layer, torso: Layer): number | null {
  const y = vector(layer, "ADBE Position")[1]!;
  if (layer.parentIndex == null) return y;
  if (layer.parentIndex !== torso.index) return null;
  return vector(torso, "ADBE Position")[1]! + y - vector(torso, "ADBE Anchor Point")[1]!;
}

/** Average height difference between the thigh joints (or hips) and the feet. */
export function legLength(layers: Layer[], matches: Match[]): number {
  const get = (r: Role) => matches.find((m) => m.role === r)?.layer;
  const torso = get("torso"), left = get("left_leg"), right = get("right_leg");
  if (!torso || !left || !right) throw new Error("I need the torso and both leg controls before I can make a walk.");
  const ground = (vector(left, "ADBE Position")[1]! + vector(right, "ADBE Position")[1]!) / 2;
  const thighs = layers.filter((l) => words(l.name).includes("thigh"));
  const tops = (thighs.length > 0 ? thighs : [get("hips")].filter((l) => l !== undefined))
    .map((l) => height(l, torso)).filter((y) => y !== null);
  if (tops.length === 0) throw new Error("I can't tell how long the legs are. Which layer is the hips?");
  const length = ground - tops.reduce((a, b) => a + b, 0) / tops.length;
  if (length <= 0) throw new Error("The feet are not below the hips, so I can't fit a walk to this pose.");
  return length;
}

export function planWalk(layers: Layer[], matches: Match[], fps: number, walk: Walk, faces: "left" | "right"): Plan {
  const plan: Plan = { forward: [], inverse: [], checks: [], parents: [], changes: [], skipped: [] };
  const sure = matches.filter((m) => m.confidence === "high");
  const get = (r: Role) => sure.find((m) => m.role === r)?.layer;
  const torso = get("torso");
  const scale = legLength(layers, sure) / walk.legLength;
  const mirror = faces === walk.faces ? 1 : -1;
  const undoSteps: Op[][] = [];
  const op = (operation: string, layer: number, args: object = {}): Op => ({ operation, args: { layer, ...args } });

  for (const role of ["torso", "left_leg", "right_leg"] as const) {
    if (get(role)!.parentIndex != null) {
      throw new Error(`The ${label(role)} control is attached to another layer. This version only supports ones that aren't.`);
    }
  }

  // The head, hips and thighs must follow the torso, or the body comes apart as it bounces.
  for (const layer of layers) {
    const loose = layer.parentIndex == null && layer.index !== torso!.index;
    const joint = layer.index === get("head")?.index || layer.index === get("hips")?.index || words(layer.name).includes("thigh");
    if (!loose || !joint) continue;
    if (layer.locked) throw new Error(`Layer "${layer.name}" is locked. Unlock it first.`);
    plan.forward.push(op("layer.set_parent", layer.index, { parentLayer: torso!.index }));
    undoSteps.push([op("layer.set_parent", layer.index, { parentLayer: null })]);
    plan.parents.push({ layer: layer.index, after: torso!.index });
    plan.changes.push(`attach "${layer.name}" to the torso so it follows the body`);
  }

  for (const part of [...new Set(walk.channels.map((c) => c.part))]) {
    const layer = get(part);
    if (!layer) { plan.skipped.push(`${label(part)}: I'm not sure which layer it is`); continue; }
    if (layer.locked) throw new Error(`Layer "${layer.name}" is locked. Unlock it first.`);
    // Duik arms have rotation sliders. On other rigs the control is a hand that you move.
    const duikArm = part.endsWith("arm") && !!layer.effectsGroup?.groups.some((g) => g.matchName === DUIK_IK);
    const channels = walk.channels.filter((c) => c.part === part &&
      (!part.endsWith("arm") || ["upper", "lower", "hand"].includes(c.channel) === duikArm));
    const moves = channels.some((c) => c.channel === "x" || c.channel === "y");
    for (const path of [...channels.map((c) => PATHS[c.channel]), ...(moves ? [POSITION] : [])]) {
      const p = findProp(layer, path);
      if (p?.keyframes?.length || p?.expression) {
        throw new Error(`"${layer.name}" is already animated. Use a still version of the character, so nothing gets overwritten.`);
      }
    }

    const undo: Op[] = [];
    const rest = vector(layer, "ADBE Position");
    if (moves) {
      plan.forward.push(op("property.separate_dimensions", layer.index, { property: POSITION, separated: true }));
      plan.checks.push({ layer: layer.index, path: POSITION, before: rest, after: [] });
    }
    if (duikArm) {
      const before = Number(findProp(layer, IK_SWITCH)?.value ?? 1);
      plan.forward.push(op("property.set", layer.index, { property: IK_SWITCH, value: 0 }));
      plan.checks.push({ layer: layer.index, path: IK_SWITCH, before, after: 0 });
      undo.push(op("property.set", layer.index, { property: IK_SWITCH, value: before }));
    }
    for (const { channel, keys } of channels) {
      const property = PATHS[channel];
      const pixels = channel === "x" || channel === "y";
      const base = channel === "x" ? rest[0]! : channel === "y" ? rest[1]! : Number(findProp(layer, property)?.value ?? 0);
      const factor = (pixels ? scale : 1) * (channel === "y" ? 1 : mirror);
      const specs = keys.map((k): KeySpec => ({
        time: Math.round((k.f / walk.fps) * fps) / fps,
        value: Math.round((base + k.v * factor) * 1000) / 1000,
        inType: k.in[0], outType: k.out[0],
        // Straight keys carry no ease. Sending one would curve them.
        ...(k.in[0] === "bezier" || k.out[0] === "bezier" ? {
          inSpeed: k.in[1] * factor, outSpeed: k.out[1] * factor,
          inInfluence: Math.max(0.1, k.in[2]), outInfluence: Math.max(0.1, k.out[2]),
        } : {}),
      }));
      plan.forward.push(op("keyframe.apply", layer.index, { property, keys: specs }));
      plan.forward.push(op("expression.set", layer.index, { property, expression: LOOP }));
      undo.push(op("expression.remove", layer.index, { property }));
      for (let i = 0; i < specs.length; i++) undo.push(op("keyframe.remove", layer.index, { property, keyIndex: 1 }));
      if (!pixels) undo.push(op("property.set", layer.index, { property, value: base }));
      plan.checks.push({ layer: layer.index, path: property, before: pixels ? undefined : base, after: specs });
    }
    if (moves) {
      undo.push(op("property.separate_dimensions", layer.index, { property: POSITION, separated: false }));
      undo.push(op("property.set", layer.index, { property: POSITION, value: rest }));
    }
    undoSteps.push(undo);
    plan.changes.push(`${label(part)} ("${layer.name}"): ${channels.map((c) => c.channel).join(", ")}, looping every ${walk.cycleFrames} frames`);
  }
  // Undo runs backwards, so the torso is back at rest before the joints are detached.
  plan.inverse = undoSteps.reverse().flat();
  return plan;
}

const close = (a: unknown, b: unknown, tolerance = 0.05): boolean => {
  const x = [a].flat() as number[], y = [b].flat() as number[];
  return [0, 1].every((i) => Math.abs((Number(x[i] ?? 0)) - (Number(y[i] ?? 0))) < tolerance);
};

export function stateMatches(layers: Layer[], plan: Plan, which: "before" | "after"): boolean {
  const at = (i: number) => layers.find((l) => l.index === i);
  const parentsOk = plan.parents.every((p) => (at(p.layer)?.parentIndex ?? null) === (which === "after" ? p.after : null));
  return parentsOk && plan.checks.every((c) => {
    const layer = at(c.layer);
    if (!layer) return false;
    const prop = findProp(layer, c.path);
    const keys = prop?.keyframes ?? [];
    if (which === "before") {
      return keys.length === 0 && !prop?.expression && (c.before === undefined || close(prop?.value ?? c.before, c.before));
    }
    if (typeof c.after === "number") return close(prop?.value, c.after);
    if (c.after.length === 0) return true; // Position itself: its separate X and Y are checked instead.
    const want = c.after;
    return keys.length === want.length && !!prop?.expression?.includes("loopOut") &&
      keys.every((k, i) => Math.abs(k.time - want[i]!.time) < 0.001 && close(k.value, want[i]!.value));
  });
}
