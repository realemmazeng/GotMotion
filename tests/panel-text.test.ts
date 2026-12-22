// Typed actions: plain walk is the regular walk, any other action goes to Claude, and gibberish is stopped early.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { MotionPlan } from "../app/motion/motion.ts";
import { hint, problem } from "../app/panel/actions.ts";
import { readAction, work } from "../app/panel/worker.ts";

test("reads what the user typed", () => {
  assert.deepEqual(readAction(" Walk "), { action: "walk", regularWalk: true });
  assert.deepEqual(readAction("sneaky walk"), { action: "sneaky walk", regularWalk: false });
  assert.deepEqual(readAction("happy dancing"), { action: "happy dancing", regularWalk: false });
  assert.deepEqual(readAction("moonwalk"), { action: "moonwalk", regularWalk: false }, "unknown words still go to Claude");
  assert.throws(() => readAction("  "), { message: problem("")! }, "the panel and the worker say the same thing");
});

test("only notes unknown words, and never blocks them", () => {
  for (const text of ["wave", "jumping", "big cartwheel", "running", "spins", "sit down", "sidewalk stomp"]) assert.equal(hint(text), null, text);
  for (const text of ["moonwalk", "facepalm", "asdf"]) {
    assert.match(hint(text)!, /don't recognise[^]*Claude will try/, text);
    assert.equal(problem(text), null, `${text} is still allowed`);
  }
});

const wave: MotionPlan = { action: "wave", frames: 24, loop: true, keys: [{ at: 0 }] };

function setup({ animated = false } = {}) {
  const did: string[] = [];
  let choice: MotionPlan | undefined, refusal: { reason: string; missing: string[] } | undefined, end = "";
  const desk = {
    find: async () => ({ info: { sprites: [{ file: "a.ai", savedGuide: "Hero" }] } }),
    map: async () => { did.push("map"); return { info: { comp: "Hero", layers: 12 } }; },
    chosen: () => choice, refused: () => refusal, verdict: () => undefined, forget: () => { choice = undefined; refusal = undefined; }, startFresh: () => {},
    animate: async (_: string, replace = false, plan?: MotionPlan) => {
      if (animated && !replace) throw new Error("It is already animated.");
      did.push(plan ? `animate ${plan.action}` : "walk");
      return { info: {} };
    },
  };
  const job = async (action: string, replace = "keep", plans: "plan" | "nothing" | "refuse" = "plan") => {
    await work(`j1\n${action}\n${replace}\na.ai`, desk, async () => {}, async (_, a) => {
      did.push(`plan ${a}`);
      if (plans === "plan") choice = { ...wave, action: a };
      if (plans === "refuse") refusal = { reason: "Turning around needs a back view.", missing: ["a back view", "a back of the head"] };
    },
      (id, state, steps) => { end = `${id} ${state} ${steps.join("\n")}`; });
    return end;
  };
  return { did, job };
}

test("any action is planned by Claude, then added", async () => {
  const t = setup();
  assert.match(await t.job("wave"), /^j1 done [^]*how to wave[^]*Done/);
  assert.deepEqual(t.did, ["map", "plan wave", "animate wave"]);
  const walk = setup();
  await walk.job("walk");
  assert.deepEqual(walk.did, ["map", "walk"], "plain walk never asks Claude");
});

test("says so when Claude finds no way to do it", async () => {
  const t = setup();
  assert.match(await t.job("swim", "keep", "nothing"), /^j1 failed [^]*couldn't work out a "swim"/);
  assert.deepEqual(t.did, ["map", "plan swim"]);
});

test("names what the sprite is missing when Claude says it can't be done", async () => {
  const t = setup();
  const end = await t.job("turn around", "keep", "refuse");
  assert.match(end, /^j1 failed [^]*\nCan't animate "turn around" with this sprite\. Turning around needs a back view\.\nMissing: a back view, a back of the head\.$/);
  assert.doesNotMatch(end, /I had to stop/);
  assert.deepEqual(t.did, ["map", "plan turn around"], "nothing is added to After Effects");
});

test("replacing reuses the plan Claude just made", async () => {
  const t = setup({ animated: true });
  assert.match(await t.job("wave"), /^j1 replace /);
  assert.match(await t.job("wave", "replace"), /^j1 done /);
  assert.deepEqual(t.did, ["map", "plan wave", "map", "animate wave"], "only one plan for two clicks");
});
