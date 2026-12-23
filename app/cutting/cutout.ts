// Cuts a flat vector character into limbs with masks, joins them, and works out the poses for a walk.
import type { Node, Shape, XY } from "./ai-shapes.ts";
import { createWalk, sample } from "../motion/gait.ts";
import type { ChannelName, Part as WalkPart } from "../rigged/walk.ts";

/** Another drawing that can take a part's place, such as an open palm for a fist. */
export interface Swap {
  /** The part it can replace. It hangs from the same joint. */
  swap?: string;
  /** Degrees to turn the drawing so it hangs like the part it replaces, and whether to mirror it first. */
  turn?: number; flip?: boolean;
  /** What the drawing shows, such as "open palm". */
  looks?: string;
}
export interface CutPart extends Swap {
  name: string; parent: string | null;
  /** The part's own pivot, and where that pivot sits on the parent's artwork. */
  joint: XY; at: XY;
  /** On the side away from the viewer. */
  far: boolean;
  show: Node[][];
  /** A straight-edged cut: keep only what's inside. Splits limbs that are drawn in one piece. */
  clip?: XY[];
}
export interface Recipe {
  name: string; sourceNames: string[]; page: XY; background: number[];
  faces: "left" | "right";
  /** Where the ground is below the assembled body, and where the sole is on the foot's artwork. */
  ground: number; sole: number; zoom: number;
  parts: ({ name: string; parent: string | null; joint: XY; at: XY; far?: boolean; show: number[]; clip?: XY[]; end?: XY } & Swap)[];
}
export interface Pose {
  frame: number; bodyY: number; angles: Record<string, number>;
  /** Parts showing another drawing in this pose: the part's name, then the drawing's. */
  swaps?: Record<string, string>;
}

/** Masks are closed, so drop a repeated last point and keep its curve. */
function tidy(path: Node[]): Node[] {
  const first = path[0]!, last = path.at(-1)!;
  if (path.length < 3 || Math.hypot(first.p[0] - last.p[0], first.p[1] - last.p[1]) > 0.01) return path;
  return [{ ...first, i: last.i }, ...path.slice(1, -1)];
}

/** Parts in stacking order, front first. */
export function cutParts(shapes: Shape[], r: Recipe): CutPart[] {
  return r.parts.map((p) => ({
    ...p, far: p.far ?? false,
    show: p.show.flatMap((n) => {
      const shape = shapes[n];
      if (!shape) throw new Error(`${p.name} needs shape ${n}, but this artwork has only ${shapes.length}. Is it the right file?`);
      return shape.paths.filter((path) => path.length > 3).map(tidy);
    }),
  }));
}

const RAD = Math.PI / 180;
/** Clockwise angle of a bone from hanging straight down, as After Effects measures rotation. */
const hang = (a: XY, b: XY) => Math.atan2(a[0] - b[0], b[1] - a[1]) / RAD;
const length = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const turn = ([x, y]: XY, deg: number): XY => [x * Math.cos(deg * RAD) - y * Math.sin(deg * RAD), x * Math.sin(deg * RAD) + y * Math.cos(deg * RAD)];

/** Every joint angle for one walk loop. Leg angles are solved so the feet land where the walk says. */
export function walkPoses(r: Recipe): { frames: number; fps: number; poses: Pose[]; stretch: number } {
  const walk = createWalk();
  const way = r.faces === walk.faces ? 1 : -1;
  const part = (name: string) => {
    const p = r.parts.find((x) => x.name === name);
    if (!p) throw new Error(`The character needs a part called ${name}.`);
    return p;
  };
  const root = part("Torso").joint;
  const thighArt = part("Near Thigh"), shinArt = part("Near Shin"), footArt = part("Near Foot");
  const upper = length(thighArt.joint, shinArt.at), lower = length(shinArt.joint, footArt.at);
  const thighRest = hang(thighArt.joint, shinArt.at), shinRest = hang(shinArt.joint, footArt.at);
  const reach = upper + lower;
  const ankleY = r.ground - (r.sole - footArt.joint[1]);
  const get = (limb: WalkPart, channel: ChannelName, f: number) =>
    sample(walk.channels.find((c) => c.part === limb && c.channel === channel)!.keys, f, walk.fps);
  const poses: Pose[] = [];
  let stretch = 0;
  for (let frame = 0; frame <= walk.cycleFrames; frame++) {
    const f = frame % walk.cycleFrames;
    const lean = get("torso", "rotation", f) * way;
    const bodyY = ankleY - reach + get("torso", "y", f) * reach;
    const angles: Record<string, number> = { Torso: lean, Head: get("head", "rotation", f) * way };
    for (const [side, limb] of [["Near", "right"], ["Far", "left"]] as const) {
      const hip = part(`${side} Thigh`).at;
      const offset = turn([hip[0] - root[0], hip[1] - root[1]], lean);
      const top: XY = [root[0] + offset[0], bodyY + offset[1]];
      const ankle: XY = [hip[0] + get(`${limb}_leg`, "x", f) * reach * way, ankleY + get(`${limb}_leg`, "y", f) * reach];
      const far = length(top, ankle);
      stretch = Math.max(stretch, far / reach);
      const d = Math.min(far, reach * 0.9999);
      const line = hang(top, ankle);
      const open = Math.acos((upper ** 2 + d ** 2 - lower ** 2) / (2 * upper * d)) / RAD;
      // Knees bend towards the walking direction. Turning clockwise moves a hanging leg left.
      const thigh = line + open * way;
      const knee: XY = [top[0] - Math.sin(thigh * RAD) * upper, top[1] + Math.cos(thigh * RAD) * upper];
      const thighTurn = thigh - thighRest, shinTurn = hang(knee, ankle) - shinRest;
      angles[`${side} Thigh`] = thighTurn - lean;
      angles[`${side} Shin`] = shinTurn - thighTurn;
      angles[`${side} Foot`] = get(`${limb}_leg`, "rotation", f) * way - shinTurn;
      // Arms are often drawn held slightly out, so measure from how each one hangs in the artwork.
      const upperRest = hang(part(`${side} Upper Arm`).joint, part(`${side} Forearm`).at);
      const fore = part(`${side} Forearm`);
      const foreRest = hang(fore.joint, fore.end ?? part(`${side} Hand`).at);
      angles[`${side} Upper Arm`] = get(`${limb}_arm`, "upper", f) * way - upperRest - lean;
      angles[`${side} Forearm`] = get(`${limb}_arm`, "lower", f) * way - (foreRest - upperRest);
    }
    poses.push({ frame, bodyY, angles });
  }
  return { frames: walk.cycleFrames, fps: walk.fps, poses, stretch };
}
