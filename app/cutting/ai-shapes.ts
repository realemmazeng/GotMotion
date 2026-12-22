// Reads the vector outlines out of an Illustrator .ai file, using the PDF copy stored inside it.
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";

export type XY = [number, number];
/** A point on an outline, with its incoming and outgoing curve handles. */
export interface Node { p: XY; i: XY; o: XY }
export interface Shape { kind: "fill" | "stroke"; color: number[]; width: number; paths: Node[][] }
/** Everything drawn on the page. Measurements start at the page's top left. */
export interface Artwork { page: XY; shapes: Shape[] }
type Matrix = [number, number, number, number, number, number];

/** Unpacks the file, and returns the page's drawing and its size as [left, bottom, right, top]. */
function drawing(file: string): { text: string; box: number[] } {
  const buf = readFileSync(file);
  const s = buf.toString("latin1");
  if (!s.startsWith("%PDF")) throw new Error("This .ai file has no PDF copy inside. Save it from Illustrator with 'Create PDF Compatible File' on.");
  const size = (t: string) => t.match(/\/MediaBox\s*\[([^\]]*)\]/)?.[1];
  let best = "", most = 0, page = size(s);
  for (let i = s.indexOf("stream"); i >= 0; i = s.indexOf("stream", i + 6)) {
    if (s.slice(i - 3, i) === "end" || !s.slice(s.lastIndexOf(" obj", i), i).includes("FlateDecode")) continue;
    let start = i + 6;
    if (s[start] === "\r") start++;
    if (s[start] === "\n") start++;
    try {
      const text = inflateSync(buf.subarray(start, s.indexOf("endstream", start)), { finishFlush: 2 }).toString("latin1");
      page ??= size(text);
      const fills = text.match(/\sf\*?\s/g)?.length ?? 0;
      if (fills > most) { most = fills; best = text; }
    } catch { /* not a drawing */ }
  }
  const box = page?.trim().split(/\s+/).map(Number) ?? [];
  if (!best) throw new Error("I couldn't find any vector shapes in this file.");
  if (box.length !== 4 || box.some(Number.isNaN)) throw new Error("I couldn't read this file's page size.");
  return { text: best, box };
}

/** Ink colours to screen colours, roughly. */
const ink = ([c, m, y, k]: number[]) => [c!, m!, y!].map((v) => (1 - v) * (1 - k!));

const times = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
];

export function readArtwork(file: string): Artwork {
  const { text, box } = drawing(file);
  const [left, bottom, right, top] = box as [number, number, number, number];
  let state = { m: [1, 0, 0, 1, 0, 0] as Matrix, fill: [0, 0, 0], stroke: [0, 0, 0], width: 1, clip: [] as Node[][] };
  const saved: (typeof state)[] = [], shapes: Shape[] = [];
  let args: number[] = [], paths: Node[][] = [], clipping = false, last: XY = [0, 0];
  const at = (x: number, y: number): XY => {
    const m = state.m;
    return [m[0] * x + m[2] * y + m[4] - left, top - (m[1] * x + m[3] * y + m[5])];
  };
  const add = (p: XY, i = p) => { paths.at(-1)!.push({ p, i, o: p }); };
  const curve = (a: XY, b: XY, p: XY) => { paths.at(-1)!.at(-1)!.o = at(...a); add(at(...p), at(...b)); last = p; };
  const finish = () => { if (clipping) state.clip = paths; clipping = false; paths = []; };
  const paint = (kind: Shape["kind"], color: number[], from = paths) => { if (from.length) shapes.push({ kind, color, width: state.width, paths: from }); };

  for (const token of text.match(/\/?[^\s\/\[\]<>()]+/g)!) {
    if (/^-?[\d.]+$/.test(token)) { args.push(Number(token)); continue; }
    if (token[0] === "/") continue;
    const n = args;
    args = [];
    switch (token) {
      case "q": saved.push({ ...state }); break;
      case "Q": state = saved.pop() ?? state; break;
      case "cm": state.m = times(n as Matrix, state.m); break;
      case "m": last = [n[0]!, n[1]!]; paths.push([]); add(at(...last)); break;
      case "l": last = [n[0]!, n[1]!]; add(at(...last)); break;
      case "c": curve([n[0]!, n[1]!], [n[2]!, n[3]!], [n[4]!, n[5]!]); break;
      case "v": curve(last, [n[0]!, n[1]!], [n[2]!, n[3]!]); break;
      case "y": curve([n[0]!, n[1]!], [n[2]!, n[3]!], [n[2]!, n[3]!]); break;
      case "re": {
        const [x, y, w, h] = n as [number, number, number, number];
        paths.push([]);
        for (const c of [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] as XY[]) add(at(...c));
        break;
      }
      case "W": case "W*": clipping = true; break;
      case "n": finish(); break;
      case "f": case "f*": paint("fill", state.fill); finish(); break;
      case "S": paint("stroke", state.stroke); finish(); break;
      case "sh": paint("fill", [1, 0.68, 0.57], state.clip); break; // Gradients become one flat colour here.
      case "Do": shapes.push({ kind: "fill", color: [0, 0, 0], width: 0, paths: [] }); break; // Keeps shape numbers stable.
      case "scn": case "rg": case "k": if (n.length >= 3) state.fill = n.length === 4 ? ink(n) : n; break;
      case "SCN": case "RG": case "K": if (n.length >= 3) state.stroke = n.length === 4 ? ink(n) : n; break;
      case "g": state.fill = [n[0]!, n[0]!, n[0]!]; break;
      case "G": state.stroke = [n[0]!, n[0]!, n[0]!]; break;
      case "w": state.width = n[0]!; break;
    }
  }
  return { page: [right - left, top - bottom], shapes };
}
