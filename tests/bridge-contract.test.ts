// Checks our commands against the bridge's own argument validator. Does not contact After Effects.
import assert from "node:assert/strict";
import { test } from "node:test";
import { toBatch } from "../app/after-effects/ae.ts";
import { demoLayers } from "../app/demo/demo-rig.ts";
import { scanRig } from "../app/rigged/rig.ts";
import { createWalk } from "../app/motion/gait.ts";
import { planWalk } from "../app/rigged/walk.ts";

const dist = new URL("../node_modules/@kumoproductions/mcp-aftereffects/dist/", import.meta.url);

test("the bridge accepts the commands we generate", async () => {
  await import(new URL("operations/index.js", dist).href);
  const { getOp } = await import(new URL("registry.js", dist).href);
  const { validateOpArgs } = await import(new URL("opschema.js", dist).href);
  const layers = demoLayers();
  const plan = planWalk(layers, scanRig(layers).matches, 24, createWalk(), "left");
  for (const steps of [plan.forward, plan.inverse]) {
    const batch = toBatch(1, steps);
    assert.ok(batch.ops.length > 0);
    for (const { operation, args } of [{ operation: "batch.run", args: batch }, ...batch.ops]) {
      const result = validateOpArgs(getOp(operation), args);
      assert.ok(result.ok, `${operation}: ${JSON.stringify(result.issues)}`);
    }
    assert.doesNotMatch(getOp("batch.run").toJsx(batch), /unknown operation|invalid arguments|cannot run inside/);
  }
});
