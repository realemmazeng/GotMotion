// Motion plans on a made-up stick figure: sensible choices pass, broken mechanics are caught.
import assert from "node:assert/strict";
import { test } from "node:test";
import { animateScript, characterData, keyed } from "../app/after-effects/ae-sprite.ts";
import { checkPlan, measure, placeOf, planPoses, type MotionPlan } from "../app/motion/motion.ts";

import { figure } from "./figure.ts";

const hero = figure();
const wave: MotionPlan = {
  action: "wave", frames: 24, loop: true,
  keys: [
    { at: 0, angles: { "Near Upper Arm": -150, "Near Forearm": -30, Head: 3 } },
    { at: 0.5, angles: { "Near Forearm": 20, "Near Hand": 10, Head: -2 } },
  ],
};

test("a sensible wave passes, and becomes poses for every frame", () => {
  assert.deepEqual(checkPlan(hero, wave), []);
  const { poses, frames } = planPoses(hero, wave);
  assert.equal(poses.length, frames + 1);
  assert.equal(poses[12]!.angles["Near Forearm"], 20);
  assert.equal(poses[0]!.angles["Near Upper Arm"], -150);
  assert.deepEqual(poses[24]!.angles, poses[0]!.angles, "a loop ends where it began");
  assert.equal(poses[6]!.angles["Far Thigh"], 0, "parts nobody mentioned stay as drawn");
});

test("a one-time action holds its last pose", () => {
  const { poses } = planPoses(hero, { action: "point", frames: 20, loop: false, keys: [{ at: 0 }, { at: 0.5, angles: { "Near Upper Arm": -90 } }] });
  assert.equal(poses[20]!.angles["Near Upper Arm"], -90);
});

test("catches mistakes in the plan itself", () => {
  const problems = checkPlan(hero, { ...wave, frames: 3, keys: [{ at: 0.2, angles: { Tail: 10 } }, { at: 0.1 }] }).join("\n");
  assert.match(problems, /frames must be/);
  assert.match(problems, /first key must be at 0/);
  assert.match(problems, /no part called "Tail"[^]*Near Hand/, "lists the real parts");
  assert.match(problems, /forward in time/);
});

test("catches feet through the floor, unless the knees take the weight", () => {
  const sink = (angles: Record<string, number>): MotionPlan => ({ action: "crouch", frames: 24, loop: true, keys: [{ at: 0 }, { at: 0.5, lift: -0.25, angles }] });
  assert.match(checkPlan(hero, sink({})).join(), /near foot goes through the floor/);
  // Facing right, a thigh swung forward is negative, and a knee bends with a positive shin.
  // Worked out with the law of cosines for legs 90 + 80 long with the hips 42.5 lower: the feet stay right under the hips.
  const bent = { "Near Thigh": -38.5, "Near Shin": 83, "Far Thigh": -38.5, "Far Shin": 83, "Near Foot": -44.5, "Far Foot": -44.5 };
  const { reach } = measure(hero), { poses } = planPoses(hero, sink(bent));
  const ankle = hero.parts.find((p) => p.name === "Near Foot")!.joint;
  const standing = placeOf(hero, poses[0]!, "Near Foot", ankle)[1], crouched = placeOf(hero, poses[12]!, "Near Foot", ankle)[1];
  assert.ok(Math.abs(crouched - standing) < reach * 0.03, `the foot stays on the floor (moved ${(crouched - standing).toFixed(1)})`);
  assert.deepEqual(checkPlan(hero, sink(bent)), []);
});

test("catches knees bending backwards and parts that snap", () => {
  assert.match(checkPlan(hero, { ...wave, keys: [{ at: 0 }, { at: 0.5, angles: { "Far Shin": -40 } }] }).join(), /far knee bends backwards/);
  assert.match(checkPlan(hero, { ...wave, frames: 6, keys: [{ at: 0 }, { at: 0.5, angles: { Head: 170 } }] }).join(), /Head snaps/);
});

test("a plan never changes how the character is found in After Effects", () => {
  // No artwork is needed to check the keyframes, so every part gets an empty shape.
  const shapes = Array.from({ length: 400 }, () => ({ paths: [] })) as unknown as Parameters<typeof characterData>[1];
  const data = characterData(hero, shapes);
  const { poses, frames } = planPoses(hero, wave);
  const once = animateScript(data, false, { ...keyed(poses, frames), loop: false });
  assert.match(once, /"loop":false/);
  assert.match(animateScript(data, false), /var MOTION = DATA\.walk/);
  assert.equal(characterData(hero, shapes).mark, data.mark);
});
