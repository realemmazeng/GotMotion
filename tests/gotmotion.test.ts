import assert from "node:assert/strict";
import { test } from "node:test";
import { checkAePath, type Layer, type Op } from "../app/after-effects/ae.ts";
import { DemoClient, demoLayers } from "../app/demo/demo-rig.ts";
import { findProp, scanRig, vector } from "../app/rigged/rig.ts";
import { Session } from "../app/rigged/session.ts";
import { createWalk } from "../app/motion/gait.ts";
import { PATHS, planWalk } from "../app/rigged/walk.ts";

const rename = (names: Record<number, string>): Layer[] =>
  demoLayers().map((l) => ({ ...l, name: names[l.index] ?? l.name }));
const walkOn = async (c: DemoClient, faces?: "left" | "right") => {
  const s = new Session(c);
  await s.apply((await s.previewWalk(1, faces)).planId);
  return s;
};
const values = (c: DemoClient, layer: number, path: string[]) =>
  findProp(c.layers[layer - 1]!, path)!.keyframes!.map((k) => k.value as number);

test("finds controllers rather than artwork", () => {
  const { matches, questions } = scanRig(demoLayers());
  assert.equal(matches.length, 7);
  assert.equal(matches.find((m) => m.role === "head")!.layer.index, 1);
  assert.deepEqual(questions, []);
});

test("understands other naming styles", () => {
  const { matches } = scanRig(rename({ 2: "LeftHand_ctrl", 3: "ctrl_hand_right", 5: "Pelvis Controller" }));
  assert.equal(matches.find((m) => m.role === "left_arm")!.layer.index, 2);
  assert.equal(matches.find((m) => m.role === "right_arm")!.layer.index, 3);
  assert.equal(matches.find((m) => m.role === "hips")!.layer.index, 5);
});

test("asks instead of guessing, then uses the answer", async () => {
  const s = new Session(new DemoClient(rename({ 8: "Null 12" })));
  assert.match((await s.scan(1)).questions.join(), /couldn't find the left leg/);
  await assert.rejects(s.previewWalk(1), /both leg controls/);
  await s.setRole(1, "left_leg", 8);
  assert.ok((await s.previewWalk(1)).planId);
});

test("every movement loops cleanly", async () => {
  const c = new DemoClient();
  await walkOn(c);
  for (const layer of c.layers) {
    for (const p of [...layer.transformGroup!.properties, ...(layer.effectsGroup?.groups[0]?.properties ?? [])]) {
      if (!p.keyframes) continue;
      assert.equal(p.keyframes[0]!.value, p.keyframes.at(-1)!.value, `${layer.name} ${p.matchName}`);
      assert.match(p.expression!, /loopOut/);
    }
  }
});

test("scales the stride to the character's legs", async () => {
  const c = new DemoClient();
  await walkOn(c);
  const walk = createWalk();
  const learned = walk.channels.find((x) => x.part === "left_leg" && x.channel === "x")!.keys;
  assert.ok(Math.abs(values(c, 8, PATHS.x)[1]! - (530 + learned[1]!.v * (360 / walk.legLength))) < 0.01);
});

test("can face the other way", async () => {
  const left = new DemoClient(), right = new DemoClient();
  await walkOn(left, "left");
  await walkOn(right, "right");
  const a = values(left, 8, PATHS.x), b = values(right, 8, PATHS.x);
  a.forEach((v, i) => assert.ok(Math.abs((v - 530) + (b[i]! - 530)) < 0.01));
  assert.deepEqual(values(left, 8, PATHS.y), values(right, 8, PATHS.y));
});

test("undo puts the character back exactly", async () => {
  const c = new DemoClient();
  const s = await walkOn(c);
  assert.notDeepEqual(c.layers, demoLayers());
  await s.undo();
  assert.deepEqual(c.layers, demoLayers());
});

test("never overwrites existing animation or later edits", async () => {
  const c = new DemoClient();
  const s = await walkOn(c);
  await assert.rejects(s.previewWalk(1), /already animated/);
  findProp(c.layers[3]!, PATHS.y)!.keyframes![0]!.value = 999;
  await assert.rejects(s.undo(), /edited after GotMotion/);
  assert.equal(values(c, 4, PATHS.y)[0], 999);
});

test("refuses a preview that is out of date", async () => {
  const c = new DemoClient();
  const s = new Session(c);
  const p = await s.previewWalk(1);
  vectorSet(c.layers[7]!, 600);
  const moved = structuredClone(c.layers);
  await assert.rejects(s.apply(p.planId), /changed since this preview/);
  assert.deepEqual(c.layers, moved);
});
function vectorSet(layer: Layer, x: number) {
  findProp(layer, ["ADBE Transform Group", "ADBE Position"])!.value = [x, vector(layer, "ADBE Position")[1]!, 0];
}

test("puts the character back when a step fails halfway", async () => {
  class Flaky extends DemoClient {
    failed = false;
    override async run(id: number, ops: Op[], keepGoing = false) {
      if (this.failed) return super.run(id, ops, keepGoing);
      this.failed = true;
      await super.run(id, ops.slice(0, 12));
      throw new Error("boom");
    }
  }
  const c = new Flaky();
  await assert.rejects(walkOn(c), /boom.*put back/);
  assert.deepEqual(c.layers, demoLayers());
});

test("animates arms that are moved by the hand instead of Duik sliders", () => {
  const layers = demoLayers();
  layers[1]!.effectsGroup = null;
  const plan = planWalk(layers, scanRig(layers).matches, 24, createWalk(), "left");
  const props = (layer: number) => plan.forward.filter((o) => o.operation === "keyframe.apply" && o.args.layer === layer).map((o) => (o.args.property as string[]).at(-1));
  assert.deepEqual(props(2), ["ADBE Position_0", "ADBE Position_1"]);
  assert.equal(props(3).length, 3);
});

test("lands on whole frames at other frame rates", async () => {
  const c = new DemoClient(demoLayers(), 30);
  await walkOn(c);
  for (const k of findProp(c.layers[7]!, PATHS.x)!.keyframes!) {
    assert.ok(Math.abs(k.time * 30 - Math.round(k.time * 30)) < 1e-6);
  }
});

test("refuses After Effects 2020", () => {
  const exe = (y: number) => `C:/Program Files/Adobe/Adobe After Effects ${y}/Support Files/AfterFX.exe`;
  assert.throws(() => checkAePath(exe(2020), () => true), /2024 or later/);
  assert.equal(checkAePath(exe(2024), () => true), exe(2024));
});
