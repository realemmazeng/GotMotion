// A small stand-in for After Effects that runs GotMotion's sprite scripts.
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";

export function fakeAe({ refuse = "", file = "C:/4221448_2234581.ai", width = 750, height = 500 } = {}) {
  class Prop {
    data: any = null; times: number[] = []; expression = ""; kids: Record<string, Prop> = {}; added: Prop[] = [];
    name = ""; maskMode = 0;
    get numKeys() { return this.times.length; }
    property(n: string) { return (this.kids[n] ??= new Prop()); }
    addProperty() { const p = new Prop(); this.added.push(p); return p; }
    setValue(v: any) { assert.ok(v !== undefined && !Number.isNaN(v)); this.data = v; }
    expressionError = ""; setValuesAtTimes(t: number[], v: any[]) { assert.equal(t.length, v.length); assert.ok(v.flat().every(Number.isFinite)); this.times = t; this.data = v; }
    removeKey() { this.times = this.times.slice(1); }
    keyValue(i: number) { return this.data[i - 1]; }
    setInterpolationTypeAtKey() {} setSpatialTangentsAtKey() {} setTemporalContinuousAtKey() {} setTemporalAutoBezierAtKey() {}
  }
  class Layer extends Prop { parent: Layer | null = null; setParentWithJump(p: Layer) { this.parent = p; } hasVideo = true; locked = false; source = { name: "s" }; canSetCollapseTransformation = true; collapseTransformation = false; }
  class FootageItem {
    name = "OBJECTS/layer.ai"; width = width; height = height; file = { name: file.split("/").at(-1), fsName: file, exists: true };
    remove() { items.splice(items.indexOf(this), 1); }
  }
  class CompItem {
    all: Layer[] = []; bgColor: number[] = []; comment = ""; remove() { items.splice(items.indexOf(this), 1); } name: string;
    constructor(name: string) { this.name = name; }
    get numLayers() { return this.all.length; }
    layers = { add: () => { const l = new Layer(); if (refuse) l.property("ADBE Transform Group").property(refuse).setValue = () => { throw new Error("hidden"); }; this.all.unshift(l); return l; } };
    layer(n: string | number) { const l = typeof n === "number" ? this.all[n - 1] : this.all.find((x) => x.name === n); assert.ok(l, String(n)); return l; }
    openInViewer() {}
  }
  const items: any[] = [new FootageItem()];
  class File { fsName: string; exists = true; constructor(p: string) { this.fsName = p; } }
  /** Runs a script the way the bridge does: as the body of a function. */
  const run = async (code: string) => JSON.parse(JSON.stringify(runInNewContext(`(function () {${code}\n})()`, {
    app: {
      beginUndoGroup() { assert.fail("the bridge already opens an undo group"); },
      project: { importFile() { const f = new FootageItem(); items.push(f); return f; }, get numItems() { return items.length; }, item: (i: number) => items[i - 1], items: { addComp(n: string) { const c = new CompItem(n); items.push(c); return c; } } },
    },
    FootageItem, CompItem, File, ImportOptions: class {}, Shape: class {},
    MaskMode: { ADD: 1, INTERSECT: 2 }, KeyframeInterpolationType: { BEZIER: 1 },
  })));
  return { run, items, comps: () => items.filter((i) => i instanceof CompItem) as CompItem[] };
}
