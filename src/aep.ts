// Reads layers and keyframes straight from an .aep file (a RIFX container), without After Effects.
// Covers only what GotMotion needs. The format is undocumented, so treat results as best effort.
import { readFileSync } from "node:fs";
import type { Group, Key, Layer, Prop } from "./ae.ts";

interface Chunk { id: string; type?: string; data: Buffer; kids: Chunk[] }
export interface AepComp { id: number; name: string; frameRate: number; layers: Layer[] }

const INTERP: Record<number, string> = { 1: "linear", 2: "bezier", 3: "hold" };
const UNITS_PER_FRAME = 1024;
const text = (b: Buffer) => b.toString("utf8").replace(/\0+$/, "");
const nameOf = (kids: Chunk[]) => { const u = kids.find((k) => k.id === "Utf8"); return u ? text(u.data) : ""; };

function parse(buf: Buffer, start: number, end: number): Chunk[] {
  const out: Chunk[] = [];
  for (let p = start; p + 8 <= end;) {
    const id = buf.toString("latin1", p, p + 4);
    const size = buf.readUInt32BE(p + 4);
    const a = p + 8;
    const b = Math.min(a + size, end);
    if (id === "LIST") {
      const type = buf.toString("latin1", a, a + 4);
      out.push({ id, type, data: buf.subarray(a, b), kids: type === "btdk" ? [] : parse(buf, a + 4, b) });
    } else out.push({ id, data: buf.subarray(a, b), kids: [] });
    p = a + size + (size % 2);
  }
  return out;
}

function readProp(matchName: string, tdbs: Chunk, fps: number): Prop {
  const prop: Prop = { name: matchName, matchName };
  const value = tdbs.kids.find((k) => k.id === "cdat")?.data;
  const list = tdbs.kids.find((k) => k.type === "list")?.kids;
  const head = list?.find((k) => k.id === "lhd3")?.data;
  const body = list?.find((k) => k.id === "ldat")?.data;
  if (value && value.length >= 8) {
    prop.value = matchName === "ADBE Position" || matchName === "ADBE Anchor Point"
      ? [value.readDoubleBE(0), value.readDoubleBE(8), 0]
      : value.readDoubleBE(0);
  }
  const size = head?.readUInt16BE(18);
  if (head && body && size === 48) {
    prop.keyframes = Array.from({ length: head.readUInt16BE(10) }, (_, i): Key => {
      const k = body.subarray(i * size, (i + 1) * size);
      const n = (o: number) => k.readDoubleBE(8 + o * 8);
      return {
        time: k.readInt32BE(0) / UNITS_PER_FRAME / fps,
        value: n(0),
        inInterpName: INTERP[k[4]!] ?? null,
        outInterpName: INTERP[k[5]!] ?? null,
        inEase: [{ speed: n(1), influence: n(2) * 100 }],
        outEase: [{ speed: n(3), influence: n(4) * 100 }],
      };
    });
  }
  const expression = tdbs.kids.filter((k) => k.id === "Utf8").map((k) => text(k.data)).find(Boolean);
  if (expression) prop.expression = expression;
  return prop;
}

function readGroup(matchName: string, kids: Chunk[], fps: number): Group {
  const group: Group = { name: matchName, matchName, properties: [], groups: [] };
  let child = "";
  for (const k of kids) {
    if (k.id === "tdmn") child = text(k.data);
    else if (k.type === "tdbs") group.properties.push(readProp(child, k, fps));
    else if (k.type === "tdgp") group.groups.push(readGroup(child, k.kids, fps));
    // An effect keeps its parameters one level deeper.
    else if (k.type === "sspc") {
      const inner = k.kids.find((x) => x.type === "tdgp");
      if (inner) group.groups.push(readGroup(child, inner.kids, fps));
    }
  }
  return group;
}

export function readAep(path: string): AepComp[] {
  const buf = readFileSync(path);
  if (buf.toString("latin1", 0, 4) !== "RIFX") throw new Error(`${path} is not an After Effects project file.`);
  const items: { kind: number; id: number; name: string; kids: Chunk[] }[] = [];
  const walk = (chunks: Chunk[]) => {
    for (const c of chunks) {
      const idta = c.type === "Item" ? c.kids.find((k) => k.id === "idta")?.data : undefined;
      if (idta) items.push({ kind: idta.readUInt16BE(0), id: idta.readUInt32BE(16), name: nameOf(c.kids), kids: c.kids });
      walk(c.kids);
    }
  };
  walk(parse(buf, 12, 8 + buf.readUInt32BE(4)));

  return items.filter((i) => i.kind === 4).map((item) => {
    const fps = item.kids.find((k) => k.id === "cdta")!.data.readUInt16BE(156);
    const raw = item.kids.filter((k) => k.type === "Layr").map((l) => ({
      kids: l.kids, info: l.kids.find((k) => k.id === "ldta")!.data,
    }));
    const indexOf = new Map(raw.map((r, i) => [r.info.readUInt32BE(0), i + 1]));
    const layers = raw.map(({ kids, info }, i): Layer => {
      const tree = readGroup("", kids.find((k) => k.type === "tdgp")?.kids ?? [], fps);
      const group = (m: string) => tree.groups.find((g) => g.matchName === m) ?? null;
      return {
        index: i + 1,
        id: info.readUInt32BE(0),
        // A layer without its own name shows its source's name.
        name: nameOf(kids) || (items.find((x) => x.id === info.readUInt32BE(40))?.name ?? ""),
        locked: false,
        parentIndex: indexOf.get(info.readUInt32BE(132)) ?? null,
        transformGroup: group("ADBE Transform Group"),
        effectsGroup: group("ADBE Effect Parade"),
      };
    });
    return { id: item.id, name: item.name, frameRate: fps, layers };
  });
}
