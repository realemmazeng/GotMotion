// Typed actions: plain walk is the regular walk, any other action goes to Claude, and gibberish is stopped early.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { MotionPlan } from "../app/motion/motion.ts";
import type { Motion } from "../app/agent/sprite.ts";
import type { Better } from "../app/agent/run.ts";
import { hint, improve, problem, wish } from "../app/panel/actions.ts";
import { readAction, work } from "../app/panel/worker.ts";

test("reads what the user typed", () => {
  assert.deepEqual(readAction(" Walk "), { action: "walk", regularWalk: true });
  assert.deepEqual(readAction("sneaky walk"), { action: "sneaky walk", regularWalk: false });
  assert.deepEqual(readAction("happy dancing"), { action: "happy dancing", regularWalk: false });
  assert.deepEqual(readAction("moonwalk"), { action: "moonwalk", regularWalk: false }, "unknown words still go to Claude");
  assert.throws(() => readAction("  "), { message: problem("")! }, "the panel and the worker say the same thing");
});

test("finds the action in a chatty request", () => {
  for (const [said, action] of [["Can you make her jump, please?", "jump"], ["Walking.", "walk"], ["please do a backflip!", "do a backflip"], ["a sneaky  walk", "sneaky walk"], ["wave", "wave"], ["?", ""]]) assert.equal(wish(said!), action, said);
});

test("only notes unknown words, and never blocks them", () => {
  for (const text of ["wave", "jumping", "big cartwheel", "running", "spins", "sit down", "sidewalk stomp"]) assert.equal(hint(text), null, text);
  for (const text of ["moonwalk", "facepalm", "asdf"]) {
    assert.match(hint(text)!, /don't recognise[^]*I'll try/, text);
    assert.equal(problem(text), null, `${text} is still allowed`);
  }
});

const wave: MotionPlan = { action: "wave", frames: 24, loop: true, keys: [{ at: 0 }] };

const scored = (overall: number) => ({ readable: 5, weight: 5, appeal: 5, polish: 5, overall, flaw: "Bend more.", strength: "Clear" });

function setup({ animated = false, cut = true, last = undefined as Motion | undefined, score = 0 } = {}) {
  const asked: (Better | undefined)[] = [];
  const did: string[] = [], said: string[] = [];
  let choice: MotionPlan | undefined, refusal: { reason: string; missing: string[] } | undefined, end = "";
  const desk = {
    find: async () => ({ info: { sprites: [{ file: "a.ai", savedGuide: cut ? "Hero" : null }] } }),
    map: async () => { did.push("map"); return { info: { comp: "Hero", layers: 12 } }; },
    chosen: () => choice, refused: () => refusal, verdict: () => score ? scored(score) : undefined, last: () => last, remember: (_: string, m?: Motion) => { last = m; }, review: async () => { did.push("judge"); return scored(6); }, forget: () => { choice = undefined; refusal = undefined; }, startFresh: () => {},
    animate: async (_: string, replace = false, plan?: MotionPlan) => {
      if (animated && !replace) throw new Error("It is already animated.");
      did.push(plan ? `animate ${plan.action}` : "walk");
      return { info: {} };
    },
  };
  const job = async (action: string, replace = "keep", plans: "plan" | "nothing" | "refuse" = "plan", kind = "animate") => {
    await work(`j1\n${kind}\n${action}\n${replace}\na.ai`, desk, async () => {}, async (_, a, __, better) => {
      asked.push(better);
      did.push(`plan ${a}`);
      if (plans === "plan") choice = { ...wave, action: a };
      if (plans === "refuse") refusal = { reason: "Turning around needs a back view.", missing: ["a back view", "a back of the head"] };
    },
      (id, state, lines) => { said.push(...lines); end = `${id} ${state} ${lines.join("\n")}`; });
    return end;
  };
  return { did, said, asked, job, now: () => last };
}

test("any action is planned by Claude, then added", async () => {
  const t = setup();
  assert.match(await t.job("wave"), /^j1 done Done/);
  assert.ok(t.said.includes("Working out how to wave"));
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
  assert.match(end, /^j1 failed Can't animate "turn around" with this sprite\. Turning around needs a back view\.\nMissing: a back view, a back of the head\.$/);
  assert.doesNotMatch(end, /I had to stop/);
  assert.deepEqual(t.did, ["map", "plan turn around"], "nothing is added to After Effects");
});

test("replacing reuses the plan Claude just made", async () => {
  const t = setup({ animated: true });
  assert.match(await t.job("wave"), /^j1 replace /);
  assert.match(await t.job("wave", "replace"), /^j1 done /);
  assert.deepEqual(t.did, ["map", "plan wave", "map", "animate wave"], "only one plan for two clicks");
});

test("a new action makes a new plan and replaces the old animation", async () => {
  const t = setup({ animated: true });
  assert.match(await t.job("jump", "again"), /^j1 done /);
  assert.deepEqual(t.did, ["map", "plan jump", "animate jump"]);
});

test("animating never cuts again by itself", async () => {
  const t = setup({ cut: false });
  assert.match(await t.job("wave"), /^j1 failed [^]*cut it again/);
  assert.deepEqual(t.did, []);
});

test("hears when someone wants a better version, and what to change", () => {
  for (const [said, change] of [["Make it better", ""], ["better!", ""], ["can you make her better please?", ""], ["make it better: swing the arm higher", "swing the arm higher"], ["improve it, more bounce", "more bounce"]]) assert.equal(improve(said!), change, said);
  for (const said of ["wave", "make it jump", "walk", "betterment"]) assert.equal(improve(said), null, said);
});

const old: Motion = { action: "wave", plan: wave, verdict: scored(6) };

test("making it better starts from the motion on screen, and replaces it", async () => {
  const t = setup({ animated: true, last: old, score: 8 });
  assert.match(await t.job("", "again", "plan", "better"), /^j1 done [^]*8\/10\. It was 6\/10 before/);
  assert.deepEqual(t.did, ["map", "plan wave", "animate wave"]);
  assert.deepEqual(t.asked[0], { last: old, note: "" });
  assert.equal(t.now()!.verdict!.overall, 8, "the next round starts from the new one");
});

test("keeps the old motion when nothing beats it, unless the user asked for a change", async () => {
  const t = setup({ animated: true, last: old, score: 6 });
  assert.match(await t.job("", "again", "plan", "better"), /^j1 done I tried again, but nothing beat the 6\/10/);
  assert.deepEqual(t.did, ["map", "plan wave"], "After Effects is left alone");
  assert.match(await t.job("faster", "again", "plan", "better"), /^j1 done Done!/);
  assert.equal(t.did.at(-1), "animate wave");
});

test("only Claude's own animations can be made better", async () => {
  const t = setup();
  assert.match(await t.job("", "again", "plan", "better"), /^j1 failed [^]*Pick an action first/);
  await t.job("wave");
  assert.equal(t.now()!.action, "wave");
  await t.job("walk");
  assert.equal(t.now(), undefined, "the regular walk has no plan");
});

test("the judge only looks when someone wants a better version, and only once", async () => {
  const t = setup();
  assert.doesNotMatch(await t.job("wave"), /judge/i);
  assert.ok(!t.did.includes("judge"), "a first version is never judged");
  await t.job("swing higher", "again", "plan", "better");
  assert.ok(!t.did.includes("judge"), "the user already said what to change");
  const again = setup({ animated: true, last: { ...old, verdict: null }, score: 8 });
  assert.match(await again.job("", "again", "plan", "better"), /8\/10\. It was 6\/10 before/);
  assert.deepEqual(again.did, ["map", "judge", "plan wave", "animate wave"]);
  assert.equal(again.asked[0]!.last.verdict!.overall, 6, "the agent hears what the judge said");
  await again.job("", "again", "plan", "better");
  assert.equal(again.did.filter((d) => d === "judge").length, 1);
});
