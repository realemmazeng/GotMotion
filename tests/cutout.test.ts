// Checks the cut-out character and runs its script in a small simulated After Effects. Uses made-up artwork.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Shape, XY } from "../app/cutting/ai-shapes.ts";
import { cutParts, walkPoses } from "../app/cutting/cutout.ts";
import { animateScript, characterData, FIND_SPRITES, mapScript } from "../app/after-effects/ae-sprite.ts";
import { fakeAe } from "./fake-ae.ts";
import { figure } from "./figure.ts";

const recipe = figure();
const node = (p: XY) => ({ p, i: p, o: p });
const shapes: Shape[] = Array.from({ length: 600 }, () => ({
  kind: "fill", color: [0, 0, 0], width: 1, paths: [Array.from({ length: 28 }, (_, i) => node([100 + i, 100 + (i % 5)]))],
}));
const parts = cutParts(shapes, recipe);
const data = characterData(recipe, shapes);
const FILE = "C:/stick.ai";
const T = "ADBE Transform Group";

test("every part attaches to a real parent and has something to show", () => {
  assert.equal(parts.length, recipe.parts.length);
  for (const p of parts) {
    assert.ok(p.show.length > 0, p.name);
    assert.ok(p.parent === null || parts.some((x) => x.name === p.parent), p.name);
  }
});

test("legs reach the ground, knees bend forwards, and the walk loops", () => {
  const { poses, stretch } = walkPoses(recipe);
  assert.ok(stretch <= 1, `legs overstretch: ${stretch}`);
  for (const p of poses) {
    for (const [name, angle] of Object.entries(p.angles)) assert.ok(Number.isFinite(angle), name);
    // Facing right, a knee that bends the wrong way would turn the shin anticlockwise.
    for (const side of ["Near", "Far"]) assert.ok(p.angles[`${side} Shin`]! > -5, `${side} knee bends backwards at ${p.frame}`);
  }
  assert.deepEqual(poses.at(-1)!.angles, poses[0]!.angles);
});

test("finds the sprite, maps it into joined limbs, and makes it walk", async () => {
  const ae = fakeAe();
  assert.deepEqual([...await ae.run(FIND_SPRITES)], [FILE]);
  const mapped = await ae.run(mapScript(data, FILE));
  assert.equal(mapped.layers, recipe.parts.length);
  const comp = ae.comps()[0]!;
  assert.deepEqual(comp.all.map((l) => l.name), parts.map((p) => p.name));
  assert.equal(comp.layer("Near Shin").parent, comp.layer("Near Thigh"));
  assert.equal(comp.layer("Head").property(T).property("ADBE Rotate Z").numKeys, 0, "mapping alone must not animate");
  const walked = await ae.run(animateScript(data, false));
  assert.equal(walked.verified, true, walked.error);
  assert.match(comp.layer("Head").property(T).property("ADBE Rotate Z").expression, /loopOut/);
});

test("mapping twice reuses the comp, and existing animation is not replaced without asking", async () => {
  const ae = fakeAe();
  await ae.run(mapScript(data, FILE));
  assert.equal((await ae.run(mapScript(data, FILE))).already, true);
  assert.equal(ae.comps().length, 1);
  await ae.run(animateScript(data, false));
  assert.match((await ae.run(animateScript(data, false))).error, /already animated/);
  assert.equal((await ae.run(animateScript(data, true))).verified, true);
});

test("a failed map says why and leaves the project as it was", async () => {
  const ae = fakeAe({ refuse: "ADBE Anchor Point" });
  const result = await ae.run(mapScript(data, FILE));
  assert.equal(result.ok, false);
  assert.match(result.error, /Far Hand, ADBE Anchor Point/);
  assert.equal(ae.items.length, 1);
  assert.match((await ae.run(animateScript(data, false))).error, /isn't mapped/);
});

test("a limb drawn in one piece gets an extra mask that keeps only its half", async () => {
  const split = structuredClone(recipe), ae = fakeAe();
  const shin = split.parts.find((p) => p.name === "Near Shin")!;
  shin.clip = [[0, 0], [10, 0], [10, 10]];
  await ae.run(mapScript(characterData(split, shapes), FILE));
  const masks = ae.comps()[0]!.layer("Near Shin").property("ADBE Mask Parade").added;
  assert.deepEqual(masks.map((m) => m.maskMode), [...shin.show.map(() => 1), 2]);
});

test("the scripts avoid JavaScript that After Effects can't read", () => {
  for (const script of [FIND_SPRITES, mapScript(data, FILE), animateScript(data, false)]) {
    const code = script.replace(/^var DATA = .*$/m, "").replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\/\*[\s\S]*?\*\//g, "''").replace(/\/\/.*$/gm, "");
    assert.doesNotMatch(code, /\b(let|const|class|async|await)\b|=>|`|\.\.\.|\.(forEach|map|filter|includes|trim)\(|JSON\./);
    assert.doesNotMatch(code, /,\s*[}\]]/);
  }
});
