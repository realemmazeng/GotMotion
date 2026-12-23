// Pictures for the agent to look at: the numbered sprite sheet, and the cut-out character walking.
import { Resvg } from "@resvg/resvg-js";
import type { Artwork, Node, Shape, XY } from "./ai-shapes.ts";
import { cutParts, walkPoses, type Pose, type Recipe } from "./cutout.ts";
import { boxOf, shapeBox } from "./guide.ts";

export type Area = [number, number, number, number];
const rgb = (c: number[]) => `rgb(${c.map((v) => Math.round(v * 255))})`;
const line = (q: Node[], closed: boolean) => {
  if (!q.length) return "";
  const next = q.slice(1).map((b, i) => `C${q[i]!.o} ${b.i} ${b.p}`).join("");
  return `M${q[0]!.p}${next}${closed ? `C${q.at(-1)!.o} ${q[0]!.i} ${q[0]!.p}Z` : ""}`;
};
const paint = (s: Shape) => s.kind === "fill"
  ? `<path d="${s.paths.map((q) => line(q, true)).join("")}" fill="${rgb(s.color)}"/>`
  : `<path d="${s.paths.map((q) => line(q, false)).join("")}" fill="none" stroke="${rgb(s.color)}" stroke-width="${s.width}"/>`;
const escape = (text: string) => text.replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`);
const touches = (a: Area, b: Area) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];

export const toPng = (svg: string): Buffer =>
  Buffer.from(new Resvg(svg, { font: { loadSystemFonts: true, defaultFontFamily: "Arial" } }).render().asPng());

export const shapesIn = (art: Artwork, area: Area) =>
  art.shapes.flatMap((s, n) => (s.paths.flat().length && touches(shapeBox(s), area) ? [{ n, s, box: shapeBox(s) }] : []));

/** The artwork with a ruler, and optionally each shape's number. */
export function spriteSvg(art: Artwork, area: Area, numbers: boolean): string {
  const [x0, y0, x1, y1] = area, w = x1 - x0, h = y1 - y0;
  const k = Math.min(1500 / w, 1500 / h), px = 1 / k;
  const step = [5, 10, 20, 50, 100, 200, 500, 1000].find((s) => s * k >= 60) ?? 2000;
  const ticks = (from: number, to: number) => Array.from({ length: Math.floor(to / step) - Math.ceil(from / step) + 1 }, (_, i) => (Math.ceil(from / step) + i) * step);
  const label = (x: number, y: number, text: string | number, color: string, anchor = "middle") =>
    `<text x="${x}" y="${y}" font-size="${13 * px}" text-anchor="${anchor}" fill="${color}" stroke="#fff" stroke-width="${3 * px}" paint-order="stroke">${text}</text>`;
  const grid = [
    ...ticks(x0, x1).map((x) => `<path d="M${x} ${y0}V${y1}" stroke="#06c" stroke-opacity=".3" stroke-width="${px}"/>${label(x, y0 + 14 * px, x, "#06c")}`),
    ...ticks(y0, y1).map((y) => `<path d="M${x0} ${y}H${x1}" stroke="#06c" stroke-opacity=".3" stroke-width="${px}"/>${label(x0 + 2 * px, y - 2 * px, y, "#06c", "start")}`),
  ].join("");
  const found = shapesIn(art, area);
  // The page background and frames don't need a number.
  const marks = numbers ? found.filter(({ box }) => (box[2] - box[0]) * (box[3] - box[1]) < w * h * 0.9)
    .map(({ n, box }) => label((box[0] + box[2]) / 2, (box[1] + box[3]) / 2 + 4 * px, n, "#d0d")).join("") : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(w * k)}" height="${Math.round(h * k)}" viewBox="${x0} ${y0} ${w} ${h}">` +
    `<rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="#fff"/>${found.map(({ s }) => paint(s)).join("")}${grid}${marks}</svg>`;
}

/** The cut-out character standing, then in nine poses of the walk, using the same cuts and joints as After Effects. */
export const walkSvg = (art: Artwork, r: Recipe): string => { const { frames, poses } = walkPoses(r); return posesSvg(art, r, poses, frames); };

/** The cut-out character standing, then nine moments spread evenly through any motion. */
export function posesSvg(art: Artwork, r: Recipe, poses: Pose[], frames: number): string {
  const parts = cutParts(art.shapes, r);
  const root = parts.find((p) => !p.parent)!;
  const size = (1080 / r.zoom), left = root.at[0] - size * 0.4, top = r.ground - size * 0.88, w = size * 0.8, h = size;
  const defs = parts.map((p, i) => {
    const area = boxOf(p.show.flat().map((n) => n.p));
    return (p.clip ? `<clipPath id="k${i}"><path d="M${p.clip.join("L")}Z"/></clipPath>` : "") +
      `<clipPath id="c${i}">${p.show.map((q) => `<path d="${line(q, true)}"/>`).join("")}</clipPath>` +
      `<g id="p${i}"${p.clip ? ` clip-path="url(#k${i})"` : ""}><g clip-path="url(#c${i})">${shapesIn(art, area).map(({ s }) => paint(s)).join("")}</g></g>`;
  }).join("");
  const spare = parts.filter((p) => p.swap);
  const matrix = (name: string, pose: Pose | null): string => {
    const p = parts.find((x) => x.name === name)!;
    const y = p.parent || !pose ? p.at[1] : pose.bodyY;
    return `${p.parent ? matrix(p.parent, pose) : ""}translate(${p.at[0]} ${y}) rotate(${pose?.angles[name] ?? p.turn ?? 0})${p.flip ? " scale(-1 1)" : ""} translate(${-p.joint[0]} ${-p.joint[1]})`;
  };
  const wanted = [null, ...Array.from({ length: 9 }, (_, i) => poses[Math.round((i * frames) / 9)]!)];
  const visible = (p: { name: string; swap?: string }, swaps: Record<string, string> = {}) => p.swap ? swaps[p.swap] === p.name : !swaps[p.name];
  const draw = (pose: Pose | null, show: (p: (typeof parts)[number]) => boolean) => [...parts].reverse().filter(show)
    .map((p) => `<use href="#p${parts.indexOf(p)}" transform="${matrix(p.name, pose)}"${p.far ? ' filter="url(#dim)"' : ""}/>`).join("");
  // Spare drawings get a row of close-ups, each on the part it hangs from, next to how it is normally drawn.
  const bases = [...new Set(spare.map((p) => p.swap!))];
  const closeUps = bases.flatMap((base) => [parts.find((p) => p.name === base)!, ...spare.filter((p) => p.swap === base)]);
  /** Where a part's joint is on the standing character. */
  const spot = (name: string): XY => {
    const p = parts.find((x) => x.name === name)!, parent = parts.find((x) => x.name === p.parent);
    if (!parent) return p.at;
    const [x, y] = spot(parent.name);
    return [x + p.at[0] - parent.joint[0], y + p.at[1] - parent.joint[1]];
  };
  const rows = 2 + Math.ceil(closeUps.length / 5);
  /** How far a part's artwork reaches from a point. */
  const reach = (p: (typeof parts)[number], [x, y]: XY) => { const b = boxOf(p.show.flat().map((n) => n.p)); return Math.hypot(Math.max(x - b[0], b[2] - x), Math.max(y - b[1], b[3] - y)); };
  const extras = closeUps.map((p, i) => {
    const [x, y] = spot(p.name), cx = (i % 5) * w, cy = (2 + Math.floor(i / 5)) * h;
    // Scaled to fit instead of cropped, because the renderer loses every cropped picture after the first.
    const parent = parts.find((q) => q.name === p.parent), far = Math.max(reach(p, p.joint), parent ? reach(parent, p.at) : 0);
    const zoom = Math.min(h * 0.42, w * 0.48) / far;
    return `<g transform="translate(${cx + w / 2} ${cy + h * 0.44}) scale(${zoom}) translate(${-x} ${-y})">${draw(null, (q) => q === p || q === parent)}</g>` +
      `<text x="${cx + w / 2}" y="${cy + h * 0.94}" text-anchor="middle" font-size="${size / 32}">${escape(p.swap ? p.name : `${p.name}: ${p.looks ?? "as drawn"}`)}</text>`;
  }).join("");
  const figures = wanted.map((pose, i) => `<g transform="translate(${(i % 5) * w - left} ${Math.floor(i / 5) * h - top})">` +
    draw(pose, (p) => visible(p, pose?.swaps)) +
    `<path d="M${left} ${r.ground}h${w}" stroke="#c00" stroke-width="${size / 500}"/>` +
    `<text x="${left + w / 2}" y="${r.ground + size * 0.06}" text-anchor="middle" font-size="${size / 30}">${pose ? `frame ${pose.frame}` : "standing"}</text></g>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1800" height="${rows * 450}" viewBox="0 0 ${w * 5} ${h * rows}"><defs>` +
    `<filter id="dim" color-interpolation-filters="sRGB"><feComponentTransfer>${["R", "G", "B"].map((c) => `<feFunc${c} type="linear" slope=".84"/>`).join("")}</feComponentTransfer></filter>${defs}</defs>` +
    `<rect width="100%" height="100%" fill="${rgb(r.background)}"/>${figures}${extras}</svg>`;
}
