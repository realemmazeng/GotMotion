// The scripts the agent runs inside After Effects to find, cut up and animate a sprite.
import { createHash } from "node:crypto";
import type { Node, Shape } from "../cutting/ai-shapes.ts";
import { cutParts, walkPoses, type Pose, type Recipe } from "../cutting/cutout.ts";

const COMP = { size: 1080, seconds: 5, ground: 980 };
/** Pulls masks in slightly, so the paper colour doesn't show as a thin line. */
const TRIM = 0.2;
const round = (n: number) => Math.round(n * 1000) / 1000;

/** Keyframes for After Effects. loop is left out for the walk, which always loops. */
export interface Keyed { frames: number[]; bodyY: number[]; angles: { part: string; values: number[] }[]; loop?: boolean;
  /** Opacity for parts that change drawing: 100 while it shows, 0 while hidden. */
  shows?: { part: string; values: number[] }[] }

/** A key every second frame keeps the feet planted and is still easy to edit. */
export function keyed(poses: Pose[], frames: number): Keyed {
  const kept = poses.filter((p) => p.frame % 2 === 0 || p.frame === frames);
  const swapped = poses.flatMap((p) => Object.entries(p.swaps ?? {}));
  const drawings = new Map(swapped.flatMap(([part, drawing]) => [[part, part], [drawing, part]] as const));
  return {
    ...(drawings.size && { shows: [...drawings].map(([name, part]) => ({ part: name, values: kept.map((p) => (p.swaps?.[part] ?? part) === name ? 100 : 0) })) }),
    frames: kept.map((p) => p.frame), bodyY: kept.map((p) => round(p.bodyY)),
    angles: Object.keys(kept[0]!.angles).map((part) => ({ part, values: kept.map((p) => round(p.angles[part]!)) })),
  };
}

export interface CharacterData { name: string; mark: string; parts: object[]; walk: object; [key: string]: unknown }

/** Runs inside After Effects, so it has to be old-style JavaScript (ES3). */
const LIBRARY = `
var now = "";
/** Loads the sprite's whole page, because layers imported separately can be cropped. */
function loadSheet(file) {
  var i, item, label = DATA.name + " - full sheet";
  for (i = 1; i <= app.project.numItems; i++) {
    item = app.project.item(i);
    if (item instanceof FootageItem && item.name === label) return item;
  }
  if (!file.exists) throw new Error("The sprite file has moved: " + file.fsName);
  item = app.project.importFile(new ImportOptions(file));
  if (!(item instanceof FootageItem) || Math.abs(item.width / item.height - DATA.page[0] / DATA.page[1]) > 0.01) {
    item.remove();
    throw new Error("This sprite has changed since it was mapped. Map it again.");
  }
  item.name = label;
  return item;
}
function addMask(layer, points, unit, name, mode, trim) {
  var shape = new Shape(), v = [], a = [], b = [], i, p;
  for (i = 0; i < points.length; i++) {
    p = points[i];
    v.push([p[0] * unit, p[1] * unit]);
    a.push([p[2] * unit, p[3] * unit]);
    b.push([p[4] * unit, p[5] * unit]);
  }
  shape.vertices = v; shape.inTangents = a; shape.outTangents = b; shape.closed = true;
  var mask = layer.property("ADBE Mask Parade").addProperty("ADBE Mask Atom");
  mask.maskMode = mode;
  mask.name = name;
  mask.property("ADBE Mask Shape").setValue(shape);
  mask.property("ADBE Mask Offset").setValue(-trim * unit);
}
function transform(layer, name) { return layer.property("ADBE Transform Group").property(name); }
/** Sets a value, and says exactly which one if After Effects refuses. */
function put(layer, name, value) {
  try { transform(layer, name).setValue(value); }
  catch (e) {
    throw new Error(e.message + " [" + layer.name + ", " + name + ", video " + layer.hasVideo + ", locked " + layer.locked + ", source " + layer.source.name + "]");
  }
}
function cut(comp, sprite) {
  var unit = sprite.width / DATA.page[0], layers = {}, i, j, part, layer, k;
  for (i = DATA.parts.length - 1; i >= 0; i--) {
    part = DATA.parts[i];
    layer = comp.layers.add(sprite);
    layer.name = part.name;
    layers[part.name] = layer;
    k = part.parent ? 100 : DATA.zoom / unit * 100;
    put(layer, "ADBE Anchor Point", [part.joint[0] * unit, part.joint[1] * unit]);
    put(layer, "ADBE Position", part.parent ? [part.at[0] * unit, part.at[1] * unit] : place(part.at[1]));
    put(layer, "ADBE Scale", [part.flip ? -k : k, k]);
    // Spare drawings wait, hidden, until a motion shows them.
    if (part.swap) { put(layer, "ADBE Rotate Z", part.turn); put(layer, "ADBE Opacity", 0); }
    for (j = 0; j < part.show.length; j++) addMask(layer, part.show[j], unit, "Cut " + (j + 1), MaskMode.ADD, DATA.trim);
    if (part.clip) addMask(layer, part.clip, unit, "Keep inside", MaskMode.INTERSECT, 0);
  }
  for (i = 0; i < DATA.parts.length; i++) {
    part = DATA.parts[i];
    layer = layers[part.name];
    // "With jump" keeps the numbers set above, which are already measured on the parent.
    if (part.parent) layer.setParentWithJump(layers[part.parent]);
    try { if (layer.canSetCollapseTransformation) layer.collapseTransformation = true; } catch (e1) {}
    if (part.far) {
      try { layer.property("ADBE Effect Parade").addProperty("ADBE HUE SATURATION").property("Master Lightness").setValue(-14); } catch (e2) {}
    }
  }
  comp.comment = DATA.mark;
  comp.openInViewer();
}
function place(y) { return [DATA.size / 2, DATA.groundY - (DATA.ground - y) * DATA.zoom]; }
function findCut() {
  for (var i = 1; i <= app.project.numItems; i++) {
    var item = app.project.item(i);
    if (item instanceof CompItem && item.comment === DATA.mark) return item;
  }
  return null;
}
function clear(p) {
  p.expression = "";
  while (p.numKeys > 0) p.removeKey(1);
}
/** Drawings switch at once, with nothing in between. */
function setHolds(p, times, values, loop) {
  clear(p);
  p.setValuesAtTimes(times, values);
  for (var i = 1; i <= p.numKeys; i++) p.setInterpolationTypeAtKey(i, KeyframeInterpolationType.HOLD, KeyframeInterpolationType.HOLD);
  if (loop) p.expression = "loopOut('cycle')";
}
function setKeys(p, times, values, spatial, loop) {
  var i, j, flat;
  clear(p);
  p.setValuesAtTimes(times, values);
  for (i = 1; i <= p.numKeys; i++) {
    p.setInterpolationTypeAtKey(i, KeyframeInterpolationType.BEZIER, KeyframeInterpolationType.BEZIER);
    if (spatial) {
      flat = [];
      for (j = 0; j < p.keyValue(i).length; j++) flat.push(0);
      p.setSpatialTangentsAtKey(i, flat, flat);
    }
    p.setTemporalContinuousAtKey(i, true);
    p.setTemporalAutoBezierAtKey(i, true);
  }
  if (loop) p.expression = "loopOut('cycle')";
}
function animate(comp, action) {
  var times = [], values, i, j, name, count = 0;
  for (i = 0; i < action.frames.length; i++) times.push(action.frames[i] / DATA.fps);
  values = [];
  for (i = 0; i < action.bodyY.length; i++) values.push(place(action.bodyY[i]));
  setKeys(transform(comp.layer("Torso"), "ADBE Position"), times, values, true, action.loop !== false);
  for (j = 0; j < action.angles.length; j++) {
    name = action.angles[j].part;
    now = "animating " + name;
    setKeys(transform(comp.layer(name), "ADBE Rotate Z"), times, action.angles[j].values, false, action.loop !== false);
    count += times.length;
  }
  for (j = 0; action.shows && j < action.shows.length; j++) {
    now = "switching " + action.shows[j].part;
    setHolds(transform(comp.layer(action.shows[j].part), "ADBE Opacity"), times, action.shows[j].values, action.loop !== false);
  }
  return count + times.length;
}
`;

/** Lists the .ai files in the open project. */
export const FIND_SPRITES = `
var found = [], seen = {}, i, item;
for (i = 1; i <= app.project.numItems; i++) {
  item = app.project.item(i);
  if (!(item instanceof FootageItem) || !item.file) continue;
  if (!/\\.ai$/i.test(String(item.file.name)) || seen[item.file.fsName]) continue;
  seen[item.file.fsName] = true;
  found.push(item.file.fsName);
}
return found;
`;

const withData = (data: object) => `var DATA = ${JSON.stringify(data)};\n${LIBRARY}`;

/** Cuts the sprite into limbs in a new comp. Leaves nothing behind if it fails. */
export const mapScript = (data: CharacterData, file: string): string => `${withData(data)}
var comp = findCut(), before = app.project.numItems, sheet;
if (comp) { comp.openInViewer(); return { comp: comp.name, layers: comp.numLayers, already: true }; }
try {
  sheet = loadSheet(new File(${JSON.stringify(file.replaceAll("\\", "/"))}));
  comp = app.project.items.addComp(DATA.name + " - GotMotion", DATA.size, DATA.size, 1, DATA.seconds, DATA.fps);
  comp.bgColor = DATA.background;
  cut(comp, sheet);
  return { comp: comp.name, layers: comp.numLayers, already: false };
} catch (e) {
  try { if (comp) comp.remove(); } catch (e3) {}
  try { if (sheet && app.project.numItems > before) sheet.remove(); } catch (e4) {}
  return { ok: false, error: e.message };
}
`;

/** Adds the action's keyframes, then reads them back. A motion is a plan Claude made. Without one it does the regular walk. */
export const animateScript = (data: CharacterData, replace: boolean, motion?: Keyed): string => `${withData({ ...data, parts: [], rest: (data.parts as { name: string; swap?: string; turn?: number }[]).map((p) => ({ name: p.name, turn: p.turn ?? 0, opacity: p.swap ? 0 : 100 })) })}
var MOTION = ${motion ? JSON.stringify(motion) : "DATA.walk"};
var comp = findCut(), i, layer, p, keys = 0, problems = [];
if (!comp) return { ok: false, error: "This character isn't mapped in the open project yet." };
if (!${replace}) {
  for (i = 1; i <= comp.numLayers; i++) {
    layer = comp.layer(i);
    if (transform(layer, "ADBE Rotate Z").numKeys || transform(layer, "ADBE Position").numKeys) return { ok: false, error: "It is already animated. Ask the user before replacing that animation." };
  }
}
// A new motion may not use every part, so none may keep moving to the old one.
for (i = 0; ${replace} && i < DATA.rest.length; i++) {
  p = transform(comp.layer(DATA.rest[i].name), "ADBE Rotate Z");
  if (p.numKeys || p.expression) { clear(p); p.setValue(DATA.rest[i].turn); }
  p = transform(comp.layer(DATA.rest[i].name), "ADBE Opacity");
  if (p.numKeys || p.expression) { clear(p); p.setValue(DATA.rest[i].opacity); }
}
try { animate(comp, MOTION); }
catch (e) { return { ok: false, error: e.message + (now ? " while " + now : "") + ". Some keyframes may have been added. Ctrl+Z in After Effects removes them." }; }
for (i = 0; i < MOTION.angles.length; i++) {
  p = transform(comp.layer(MOTION.angles[i].part), "ADBE Rotate Z");
  keys += p.numKeys;
  if (p.numKeys !== MOTION.frames.length || p.expressionError) problems.push(MOTION.angles[i].part);
}
for (i = 0; MOTION.shows && i < MOTION.shows.length; i++) {
  p = transform(comp.layer(MOTION.shows[i].part), "ADBE Opacity");
  if (p.numKeys !== MOTION.frames.length || p.expressionError) problems.push(MOTION.shows[i].part);
}
comp.time = 0;
comp.openInViewer();
if (problems.length) return { ok: false, error: "These parts didn't animate properly: " + problems.join(", ") };
return { comp: comp.name, keys: keys + transform(comp.layer("Torso"), "ADBE Position").numKeys, verified: true };
`;

/** Everything After Effects needs to cut out and animate one character. */
export function characterData(r: Recipe, shapes: Shape[]): CharacterData {
  const parts = cutParts(shapes, r);
  const { frames, fps, poses } = walkPoses(r);
  const flat = (paths: Node[][]) => paths.map((path) => path.map(({ p, i, o }) =>
    [p[0], p[1], i[0] - p[0], i[1] - p[1], o[0] - p[0], o[1] - p[1]].map(round)));
  const data = {
    name: r.name, page: r.page, background: r.background, trim: TRIM, sourceNames: r.sourceNames, ground: r.ground, fps,
    size: COMP.size, seconds: COMP.seconds, groundY: COMP.ground, zoom: r.zoom,
    parts: parts.map((p) => ({ ...p, show: flat(p.show), clip: p.clip?.map(([x, y]) => [x, y, 0, 0, 0, 0]) })),
    // Only the regular walk goes in here. Motion plans stay out, or the mark below would change and the character would look unmapped.
    walk: keyed(poses, frames),
  };
  // Marks the comp, so a character that is mapped again later isn't mixed up with the old one.
  return { ...data, mark: `GotMotion ${createHash("sha1").update(JSON.stringify(data)).digest("hex").slice(0, 10)}` };
}
