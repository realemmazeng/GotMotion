// Tries the generated walk on a real rig. The .aep is not in the repo, so set WALK_RIG_AEP to run this.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readAep } from "../app/after-effects/aep.ts";
import { createWalk } from "../app/motion/gait.ts";
import { scanRig } from "../app/rigged/rig.ts";
import { planWalk } from "../app/rigged/walk.ts";

const file = process.env.WALK_RIG_AEP;

test("animates a real Duik rig without questions or skipped parts", { skip: !file && "WALK_RIG_AEP is not set" }, () => {
  const comp = readAep(file!).find((c) => c.name === "TheReggie-StaticRig")!;
  const { matches, questions } = scanRig(comp.layers);
  assert.deepEqual(questions, []);
  const plan = planWalk(comp.layers, matches, comp.frameRate, createWalk(), "left");
  assert.deepEqual(plan.skipped, []);
  assert.equal(plan.parents.length, 4);
});
