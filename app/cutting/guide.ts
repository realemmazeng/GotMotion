// Turns the agent's cutting guide into a complete character, or explains everything that is wrong with it.
import type { Artwork, XY } from "./ai-shapes.ts";
import type { Recipe, Swap } from "./cutout.ts";

export interface DraftPart extends Swap {
  name: string; parent?: string | null; joint?: XY; at?: XY; end?: XY; far?: boolean; show: number[]; clip?: XY[];
}
export interface Draft { name: string; faces: "left" | "right"; parts: DraftPart[] }
type Box = [number, number, number, number];

const SIDES = ["Near", "Far"] as const;
/** Every part the walk needs, and what each one hangs from. */
export const REQUIRED: Record<string, string | null> = {
  Torso: null, Head: "Torso",
  ...Object.fromEntries(SIDES.flatMap((s) => [
    [`${s} Upper Arm`, "Torso"], [`${s} Forearm`, `${s} Upper Arm`],
    [`${s} Thigh`, "Torso"], [`${s} Shin`, `${s} Thigh`], [`${s} Foot`, `${s} Shin`],
  ])),
};
/** How tall the character stands in the 1080 px comp. */
const HEIGHT = 880;
const round = (n: number) => Math.round(n * 100) / 100;

export function boxOf(points: XY[]): Box {
  const x = points.map((p) => p[0]), y = points.map((p) => p[1]);
  return [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)];
}
export const shapeBox = (shape: Artwork["shapes"][number]): Box => boxOf(shape.paths.flat().map((n) => n.p));

/** Puts each spare drawing right behind the part it replaces, hanging from the same place. */
function placeSwaps(draft: Draft): Draft {
  const parts = draft.parts.filter((p) => !p.swap);
  for (const p of draft.parts.filter((q) => q.swap).reverse()) {
    const i = parts.findIndex((q) => q.name === p.swap), base = parts[i];
    if (base) parts.splice(i + 1, 0, { ...p, parent: base.parent, at: base.at });
    else parts.push(p);
  }
  return { ...draft, parts };
}

export function completeGuide(given: Draft, art: Artwork, fileName: string): Recipe {
  const draft = placeSwaps(given);
  const problems: string[] = [];
  const stop = () => { if (problems.length) throw new Error(`The cutting guide needs fixing:\n- ${problems.join("\n- ")}`); };
  const byName = new Map(draft.parts.map((p) => [p.name, p]));
  if (byName.size !== draft.parts.length) problems.push("Two parts have the same name.");
  for (const [name, parent] of Object.entries(REQUIRED)) {
    const p = byName.get(name);
    if (!p) problems.push(`"${name}" is missing.`);
    else if ((p.parent ?? null) !== parent) problems.push(`"${name}" should have parent ${parent ? `"${parent}"` : "null"}.`);
  }
  const boxes = new Map<string, Box>();
  for (const p of draft.parts) {
    if (p.swap) {
      const base = byName.get(p.swap);
      if (!base || base.swap) { problems.push(`"${p.name}" can't replace "${p.swap}", because that isn't one of the character's parts.`); continue; }
      if (!p.name.startsWith(`${p.swap} `)) problems.push(`"${p.name}" should be called "${p.swap}" and then what it shows, such as "${p.swap} open palm".`);
    }
    if (p.parent && byName.get(p.parent)?.swap) problems.push(`"${p.name}" can't hang from "${p.parent}", because that is only a spare drawing.`);
    if (p.name !== "Torso") {
      if (!p.parent || !byName.has(p.parent)) problems.push(`"${p.name}" needs a parent that is in the guide.`);
      if (!p.joint || !p.at) problems.push(`"${p.name}" needs both "joint" and "at".`);
      const seen = new Set<string>();
      for (let q: DraftPart | undefined = p; q; q = q.parent ? byName.get(q.parent) : undefined) {
        if (seen.has(q.name)) { problems.push(`"${p.name}" is attached to itself in a circle.`); break; }
        seen.add(q.name);
      }
    }
    const good = p.show.filter((n) => art.shapes[n]?.paths.some((path) => path.length > 3));
    const bad = p.show.filter((n) => !good.includes(n));
    // A stray shape doesn't matter when the part still has others. Sending the guide back would cost more time than it is worth.
    if (bad.length && !good.length) problems.push(`"${p.name}" uses ${bad.join(", ")}, which ${bad.length > 1 ? "aren't closed shapes" : "isn't a closed shape"} in this artwork.`);
    if (!good.length) { if (!bad.length) problems.push(`"${p.name}" shows nothing.`); continue; }
    let box = boxOf(good.flatMap((n) => art.shapes[n]!.paths.flat().map((node) => node.p)));
    if (p.clip) {
      const c = boxOf(p.clip);
      box = [Math.max(box[0], c[0]), Math.max(box[1], c[1]), Math.min(box[2], c[2]), Math.min(box[3], c[3])];
      if (box[0] >= box[2] || box[1] >= box[3]) problems.push(`"${p.name}": the clip misses the artwork completely.`);
    }
    boxes.set(p.name, box);
  }
  stop();

  const near = ([x, y]: XY, [x0, y0, x1, y1]: Box, slack: number) => {
    const room = 2 + slack * Math.max(x1 - x0, y1 - y0);
    return x >= x0 - room && x <= x1 + room && y >= y0 - room && y <= y1 + room;
  };
  const show = (b: Box) => `x ${round(b[0])} to ${round(b[2])}, y ${round(b[1])} to ${round(b[3])}`;
  // Hips often sit a little below a short shirt, so attaching points get more room.
  for (const p of draft.parts) {
    if (p.name === "Torso") continue;
    const own = boxes.get(p.name)!, parent = boxes.get(p.parent!)!;
    if (!near(p.joint!, own, 0.15)) problems.push(`"${p.name}": joint ${p.joint} is not on the part (${show(own)}).`);
    if (!near(p.at!, parent, 0.3)) problems.push(`"${p.name}": at ${p.at} is not on its parent's artwork, "${p.parent}" (${show(parent)}).`);
  }
  const span = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const get = (name: string) => byName.get(name)!;
  const legs = SIDES.map((s) => {
    const upper = span(get(`${s} Thigh`).joint!, get(`${s} Shin`).at!);
    const lower = span(get(`${s} Shin`).joint!, get(`${s} Foot`).at!);
    const foot = boxes.get(`${s} Foot`)![3] - get(`${s} Foot`).joint![1];
    if (upper < 1 || lower < 1) problems.push(`The ${s.toLowerCase()} leg has no length. Check the hip, knee and ankle points.`);
    if (foot < 0) problems.push(`"${s} Foot": the ankle joint is below the sole.`);
    if (!byName.has(`${s} Hand`) && !get(`${s} Forearm`).end) problems.push(`"${s} Forearm" needs "end" (the wrist), because there is no "${s} Hand".`);
    return { upper, lower, foot };
  });
  const [a, b] = legs as [typeof legs[number], typeof legs[number]];
  const whole = a.upper + a.lower;
  if ([a.upper - b.upper, a.lower - b.lower, a.foot - b.foot].some((d) => Math.abs(d) > whole * 0.03)) {
    problems.push("The two legs are different lengths. Use the same shapes and joints for both legs, and change only the hip's \"at\".");
  }
  stop();

  // The body turns and bounces around the point midway between the hips.
  const hips = [get("Near Thigh").at!, get("Far Thigh").at!];
  const root: XY = [round((hips[0]![0] + hips[1]![0]) / 2), round((hips[0]![1] + hips[1]![1]) / 2)];
  const ground = root[1] + whole + a.foot;
  const lift = (p: DraftPart): number => p.parent ? lift(byName.get(p.parent)!) + p.at![1] - p.joint![1] : 0;
  const top = Math.min(...draft.parts.filter((p) => !p.swap).map((p) => boxes.get(p.name)![1] + lift(p)));
  const [w, h] = art.page;
  const paper = art.shapes.find((s) => {
    if (s.kind !== "fill" || !s.paths.length) return false;
    const [x0, y0, x1, y1] = shapeBox(s);
    return (x1 - x0) * (y1 - y0) > w * h * 0.9;
  });
  return {
    name: draft.name, sourceNames: [fileName.replace(/\.[^.]+$/, "").toLowerCase()], page: art.page,
    background: paper?.color ?? [1, 1, 1], faces: draft.faces, ground: round(ground), sole: round(boxes.get("Near Foot")![3]),
    zoom: round(HEIGHT / (ground - top)),
    parts: draft.parts.map((p) => ({
      name: p.name, parent: p.parent ?? null, joint: p.parent ? p.joint! : root, at: p.parent ? p.at! : root,
      ...(p.end && { end: p.end }), ...(p.name.startsWith("Far ") || p.far ? { far: true } : {}),
      show: p.show, ...(p.clip && { clip: p.clip }), ...(p.looks && { looks: p.looks }),
      ...(p.swap && { swap: p.swap, turn: p.turn ?? 0, ...(p.flip && { flip: true }) }),
    })),
  };
}
