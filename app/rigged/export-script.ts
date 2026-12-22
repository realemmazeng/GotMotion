// npm run script -- <file.aep> <still comp> <output.jsx> <left|right> [small|average|large]
// Writes a one-time After Effects script that adds the walk. For when the live bridge can't connect.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Layer } from "../after-effects/ae.ts";
import { readAep } from "../after-effects/aep.ts";
import { scanRig } from "./rig.ts";
import { createWalk, SIZES } from "../motion/gait.ts";
import { planWalk, type Plan } from "./walk.ts";

/** Runs inside After Effects, so it has to be old-style JavaScript (ES3). */
const RUNNER = `
function find(layer, path) {
  var node = layer;
  for (var i = 0; i < path.length; i++) { node = node.property(path[i]); if (!node) return null; }
  return node;
}
function type(name) {
  if (name === "linear") return KeyframeInterpolationType.LINEAR;
  if (name === "hold") return KeyframeInterpolationType.HOLD;
  return KeyframeInterpolationType.BEZIER;
}
function report(text) {
  var f = new File(new File($.fileName).parent.fsName + "/walk-result.txt");
  f.encoding = "UTF-8";
  if (f.open("w")) { f.write(text); f.close(); }
}
function getComp() {
  for (var i = 1; i <= app.project.numItems; i++) {
    var item = app.project.item(i);
    if (item instanceof CompItem && item.name === COMP) return item;
  }
  throw new Error('I could not find the comp "' + COMP + '".');
}
function check(comp) {
  if (parseInt(app.version, 10) < 24) throw new Error("This needs After Effects 2024 or later.");
  var i, p, layer;
  for (i = 0; i < NAMES.length; i++) {
    layer = i < comp.numLayers ? comp.layer(i + 1) : null;
    if (!layer || (NAMES[i] && layer.name !== NAMES[i])) throw new Error("The layers changed since this script was made (layer " + (i + 1) + ").");
  }
  for (i = 0; i < OPS.length; i++) {
    layer = comp.layer(OPS[i].args.layer);
    if (layer.locked) throw new Error('Unlock the layer "' + layer.name + '" first.');
    if (OPS[i].operation === "layer.set_parent") {
      if (layer.parent) throw new Error('"' + layer.name + '" is already attached to another layer.');
      continue;
    }
    p = find(layer, OPS[i].args.property);
    if (!p) throw new Error('A control is missing on "' + layer.name + '".');
    if (p.numKeys > 0) throw new Error('"' + layer.name + '" is already animated. Nothing was changed.');
  }
  for (i = 0; i < REST.length; i++) {
    p = find(comp.layer(REST[i].layer), REST[i].path).value;
    if (Math.abs(p[0] - REST[i].value[0]) > 0.1 || Math.abs(p[1] - REST[i].value[1]) > 0.1) {
      throw new Error('"' + comp.layer(REST[i].layer).name + '" has moved since this script was made.');
    }
  }
}
function applyKeys(p, keys) {
  var i, k, n;
  for (i = 0; i < keys.length; i++) p.setValueAtTime(keys[i].time, keys[i].value);
  for (i = 0; i < keys.length; i++) {
    k = keys[i];
    n = p.nearestKeyIndex(k.time);
    if (k.inInfluence !== undefined) {
      p.setTemporalEaseAtKey(n, [new KeyframeEase(k.inSpeed, k.inInfluence)], [new KeyframeEase(k.outSpeed, k.outInfluence)]);
    }
    p.setInterpolationTypeAtKey(n, type(k.inType), type(k.outType));
  }
}
function runStep(comp, step) {
  var a = step.args, layer = comp.layer(a.layer);
  if (step.operation === "layer.set_parent") { layer.parent = comp.layer(a.parentLayer); return; }
  var p = find(layer, a.property);
  if (step.operation === "property.separate_dimensions") p.dimensionsSeparated = a.separated;
  else if (step.operation === "property.set") p.setValue(a.value);
  else if (step.operation === "keyframe.apply") applyKeys(p, a.keys);
  else if (step.operation === "expression.set") p.expression = a.expression;
  else throw new Error("Unknown step " + step.operation);
}
/** Reads everything back and compares it with what was meant to be written. */
function verify(comp) {
  var problems = [], keys = 0, i, j, step, p, want;
  for (i = 0; i < OPS.length; i++) {
    step = OPS[i];
    if (step.operation !== "keyframe.apply") continue;
    p = find(comp.layer(step.args.layer), step.args.property);
    want = step.args.keys;
    if (p.numKeys !== want.length) { problems.push(comp.layer(step.args.layer).name + ": wrong number of keys"); continue; }
    for (j = 0; j < want.length; j++) {
      keys++;
      if (Math.abs(p.keyValue(j + 1) - want[j].value) > 0.05 || Math.abs(p.keyTime(j + 1) - want[j].time) > 0.001) {
        problems.push(comp.layer(step.args.layer).name + " / " + p.name + ": key " + (j + 1) + " is " + p.keyValue(j + 1) + ", expected " + want[j].value);
      }
    }
    if (p.expressionError) problems.push(comp.layer(step.args.layer).name + ": " + p.expressionError);
  }
  return { keys: keys, problems: problems };
}
(function () {
  var started = false, done = 0;
  try {
    var comp = getComp();
    check(comp);
    app.beginUndoGroup("GotMotion walk");
    started = true;
    for (var i = 0; i < OPS.length; i++) { runStep(comp, OPS[i]); done++; }
    app.endUndoGroup();
    started = false;
    comp.openInViewer();
    var v = verify(comp);
    var ok = v.problems.length === 0;
    report((ok ? "OK" : "PROBLEMS") + "\\nAE " + app.version + "\\ncomp " + comp.name + "\\nsteps " + done + "\\nkeys " + v.keys + "\\n" + v.problems.join("\\n"));
    alert(ok ? "The walk was added. Press the spacebar to play it. Ctrl+Z undoes it."
      : "The walk was added, but " + v.problems.length + " thing(s) look wrong. Press Ctrl+Z to undo it.");
  } catch (e) {
    if (started) app.endUndoGroup();
    report("FAILED after " + done + " steps\\nAE " + app.version + "\\n" + e.message + " (line " + e.line + ")");
    alert("GotMotion stopped: " + e.message + (done > 0 ? "\\n\\nPress Ctrl+Z to undo the part that ran." : "\\n\\nNothing was changed."));
  }
})();
`;

export function buildScript(compName: string, layers: Layer[], plan: Plan): string {
  // Plain ASCII, so unusual layer names survive whatever encoding After Effects assumes.
  const js = (v: unknown) => JSON.stringify(v).replace(/[^\x20-\x7e]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
  const rest = plan.checks.filter((c) => Array.isArray(c.before)).map((c) => ({ layer: c.layer, path: c.path, value: c.before }));
  return `// Made by GotMotion. In After Effects 2024: File > Scripts > Run Script File.\n` +
    `var COMP = ${js(compName)};\nvar NAMES = ${js(layers.map((l) => l.name))};\nvar REST = ${js(rest)};\n` +
    `var OPS = [\n${plan.forward.map((o) => "  " + js(o)).join(",\n")}\n];\n${RUNNER}`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [file, compName, output, facing, size = "average"] = process.argv.slice(2);
  const known = SIZES.find((s) => s === size);
  if (!file || !compName || !output || !known || (facing !== "left" && facing !== "right")) throw new Error("Usage: npm run script -- <file.aep> <still comp> <output.jsx> <left|right> [small|average|large]");
  const comp = readAep(file).find((c) => c.name === compName);
  if (!comp) throw new Error(`No comp called "${compName}" in ${file}`);
  const { matches, questions } = scanRig(comp.layers);
  const plan = planWalk(comp.layers, matches, comp.frameRate, createWalk({ size: known }), facing);
  mkdirSync(dirname(resolve(output)), { recursive: true });
  writeFileSync(output, buildScript(comp.name, comp.layers, plan));
  for (const line of [...plan.changes, ...plan.skipped.map((s) => `SKIPPED ${s}`), ...questions.map((q) => `QUESTION ${q}`)]) console.log(`  ${line}`);
  console.log(`Wrote ${resolve(output)} (${plan.forward.length} steps)`);
}
