// Runs the generated After Effects script against a small simulated After Effects.
import assert from "node:assert/strict";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import type { Layer } from "../app/after-effects/ae.ts";
import { DemoClient, demoLayers } from "../app/demo/demo-rig.ts";
import { buildScript } from "../app/rigged/export-script.ts";
import { findProp, scanRig } from "../app/rigged/rig.ts";
import { createWalk } from "../app/motion/gait.ts";
import { PATHS, planWalk } from "../app/rigged/walk.ts";

function fakeAe(layers: Layer[]) {
  class CompItem {}
  const client = new DemoClient(layers);
  const log = { alerts: [] as string[], file: "", undo: 0, eases: 0 };
  const wrapProp = (l: Layer, path: string[]) => {
    const data = findProp(l, path);
    if (!data) return null;
    return {
      name: data.matchName, expressionError: "",
      get value() { return data.value; },
      get numKeys() { return data.keyframes?.length ?? 0; },
      set dimensionsSeparated(_: boolean) {},
      set expression(e: string) { data.expression = e; },
      setValue(v: unknown) { data.value = v; },
      setValueAtTime(time: number, value: number) { (data.keyframes ??= []).push({ time, value }); data.keyframes.sort((a, b) => a.time - b.time); },
      nearestKeyIndex: (t: number) => data.keyframes!.findIndex((k) => Math.abs(k.time - t) < 1e-6) + 1,
      setTemporalEaseAtKey(n: number, i: unknown[], o: unknown[]) { assert.ok(n > 0 && i.length === 1 && o.length === 1); log.eases++; },
      setInterpolationTypeAtKey(n: number, i: number, o: number) { assert.ok(n > 0 && i > 0 && o > 0); },
      keyValue: (n: number) => data.keyframes![n - 1]!.value,
      keyTime: (n: number) => data.keyframes![n - 1]!.time,
    };
  };
  const wrap = (l: Layer): any => ({
    name: l.name, locked: l.locked,
    get parent() { return l.parentIndex == null ? null : wrap(layers[l.parentIndex - 1]!); },
    set parent(p: any) {
      void client.run(1, [{ operation: "layer.set_parent", args: { layer: l.index, parentLayer: p.index } }]);
    },
    index: l.index,
    property: (a: string) => ({ property: (b: string) => wrapProp(l, [a, b]) ?? { property: (c: string) => wrapProp(l, [a, b, c]) } }),
  });
  const comp = Object.assign(new CompItem(), { name: "Hero", numLayers: layers.length, layer: (i: number) => wrap(layers[i - 1]!), openInViewer() {} });
  class File {
    fsName = "C:/x"; encoding = "";
    get parent() { return { fsName: "C:/x" }; }
    open() { return true; } write(t: string) { log.file = t; } close() {}
  }
  const context = {
    app: { version: "24.0x55", project: { numItems: 1, item: () => comp }, beginUndoGroup() { log.undo++; }, endUndoGroup() { log.undo--; } },
    CompItem, File, $: { fileName: "C:/x/walk.jsx" }, alert: (t: string) => log.alerts.push(t),
    KeyframeInterpolationType: { LINEAR: 1, BEZIER: 2, HOLD: 3 }, KeyframeEase: class { constructor(s: number, i: number) { assert.ok(Number.isFinite(s) && i >= 0.1 && i <= 100); } },
  };
  return { log, run: (script: string) => runInNewContext(script, context) };
}
const make = (layers: Layer[]) => buildScript("Hero", layers, planWalk(layers, scanRig(layers).matches, 24, createWalk(), "left"));

test("the generated script gives the same result as the live tools", async () => {
  const layers = demoLayers();
  const script = make(layers);
  const { log, run } = fakeAe(layers);
  run(script);
  assert.match(log.file, /^OK\n/);
  assert.match(log.alerts.join(), /walk was added/);
  assert.equal(log.undo, 0);
  assert.ok(log.eases > 0);
  const live = new DemoClient();
  await live.run(1, planWalk(demoLayers(), scanRig(demoLayers()).matches, 24, createWalk(), "left").forward);
  assert.deepEqual(layers, live.layers);
});

test("the generated script changes nothing if the character is already animated or has changed", () => {
  const script = make(demoLayers());
  const cases: [(l: Layer[]) => void, RegExp][] = [
    [(l) => { findProp(l[7]!, PATHS.y)!.keyframes = [{ time: 0, value: 1 }]; }, /already animated/],
    [(l) => { l[3]!.name = "Something else"; }, /layers changed/],
    [(l) => { l[8]!.locked = true; }, /Unlock/],
    [(l) => { (findProp(l[7]!, ["ADBE Transform Group", "ADBE Position"])!.value as number[])[0] = 5; }, /has moved/],
  ];
  for (const [change, message] of cases) {
    const layers = demoLayers();
    change(layers);
    const before = structuredClone(layers);
    const { log, run } = fakeAe(layers);
    run(script);
    assert.match(log.alerts.join(), message);
    assert.match(log.alerts.join(), /Nothing was changed/);
    assert.deepEqual(layers, before);
  }
});

test("the generated script avoids JavaScript that After Effects can't read", () => {
  const code = make(demoLayers()).replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\/\/.*|\/\*[\s\S]*?\*\//g, "''");
  assert.doesNotMatch(code, /\b(let|const|class|async|await)\b|=>|`|\.\.\.|\.(forEach|map|filter|includes|trim)\(|JSON\./);
  assert.doesNotMatch(code, /,\s*[}\]]/);
});
