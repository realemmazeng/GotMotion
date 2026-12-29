import assert from "node:assert/strict";
import { test } from "node:test";
import { betterLimits, progress, readNote, readResults } from "../app/agent/run.ts";
import { work } from "../app/panel/worker.ts";
import type { MotionPlan } from "../app/motion/motion.ts";

function setup(files: string[], { saved = false, animated = false } = {}) {
  const did: string[] = [];
  const guides = new Set(saved ? files : []);
  let choice: MotionPlan | undefined;
  const desk = {
    find: async () => ({ info: { sprites: files.map((file) => ({ file, savedGuide: guides.has(file) ? "Hero" : null })) } }),
    map: async (file: string) => { did.push(`map ${file}`); return { info: { comp: "Hero", layers: 12 } }; },
    chosen: () => choice, refused: () => undefined, verdict: () => undefined, forget: () => { choice = undefined; }, startFresh: () => guides.clear(), last: () => undefined, remember: () => {}, review: async () => null,
    animate: async (file: string, replace = false) => {
      if (animated && !replace) throw new Error("It is already animated. Ask the user before replacing that animation.");
      did.push(`walk ${file}${replace ? " replace" : ""}`);
      return { info: {} };
    },
  };
  const job = async (kind: string, replace = "keep", works = true) => {
    let end = "";
    await work(`j1\n${kind}\nwalk\n${replace}\n${files[0]}`, desk, async (file) => { did.push(`cut ${file}`); if (works) guides.add(file); return { note: "Great for waving.", ideas: ["wave"] }; }, async (_, action) => { choice = { action, frames: 24, loop: true, keys: [{ at: 0 }] }; }, (id, state, lines, ideas = []) => { end = `${id} ${state} ${lines.join("\n")} [${ideas}]`; });
    return end;
  };
  return { job, did };
}

test("stops if the cutting agent didn't finish", async () => {
  const t = setup(["a.ai"]);
  assert.match(await t.job("cut", "keep", false), /^j1 failed [^]*couldn't cut this one up/);
  assert.deepEqual(t.did, ["cut a.ai"]);
});

test("shows the agent's work in plain words", () => {
  const seen = { tests: 0 };
  const line = (name: string, input = {}) => [{ name, input }];
  assert.match(progress(line("look_at_sprite"), seen)!, /Studying/);
  assert.match(progress(line("test_cutting_guide"), seen)!, /Testing the cuts/);
  assert.match(progress(line("test_cutting_guide"), seen)!, /testing again \(2\)/);
  assert.equal(progress([], seen), null);
});

test("cutting and animating are separate jobs, and animating uses the cut you saw", async () => {
  const t = setup(["a.ai"]);
  assert.match(await t.job("cut"), /^j1 done [^]*12 moving parts[^]*Great for waving\. \[wave\]$/);
  assert.deepEqual(t.did, ["cut a.ai", "map a.ai"], "nothing is animated yet");
  assert.match(await t.job("animate"), /^j1 done /);
  assert.deepEqual(t.did.slice(2), ["map a.ai", "walk a.ai"], "it isn't cut a second time");
  await t.job("cut");
  assert.equal(t.did.filter((d) => d === "cut a.ai").length, 2, "asking for a cut always cuts fresh");
  assert.match(await t.job("walk"), /^j1 failed [^]*older version/);
});

test("asks before replacing an animation", async () => {
  const t = setup(["a.ai"], { saved: true, animated: true });
  assert.match(await t.job("animate"), /^j1 replace /);
  assert.match(await t.job("animate", "replace"), /^j1 done /);
});

test("reads what the agent says about the character", () => {
  assert.deepEqual(readNote("Mapped it.\n**NOTE:** Clear side view. It can't turn around.\nTRY: Wave, jump | , look up."), { note: "Clear side view. It can't turn around.", ideas: ["wave", "jump", "look up"] });
  assert.deepEqual(readNote("All done."), { note: "", ideas: [] });
});

test("knows when the agent is done without waiting for its last words", () => {
  const answer = (text: string, is_error = false) => readResults([{ type: "tool_result", tool_use_id: "t", is_error, content: [{ type: "text", text }] }]).final;
  assert.equal(answer(JSON.stringify({ planId: "plan-1", final: true })), true);
  assert.equal(answer(JSON.stringify({ planId: "plan-1", next: "not final" })), false);
  assert.equal(answer(JSON.stringify({ final: true }), true), false);
  assert.equal(answer("final"), false);
});

test("improving aims to beat the old score, or to follow the user's change", () => {
  const last = (overall: number) => ({ action: "wave", plan: { action: "wave", frames: 24, loop: true, keys: [] }, verdict: { readable: 5, weight: 5, appeal: 5, polish: 5, overall, flaw: "x", strength: "y" } });
  assert.deepEqual(betterLimits({ last: last(6), note: "" }), { tries: 2, good: 7 });
  assert.deepEqual(betterLimits({ last: last(10), note: "" }), { tries: 2, good: 10 });
  assert.deepEqual(betterLimits({ last: last(6), note: "faster" }), { tries: 2, good: 6 });
  assert.deepEqual(betterLimits({ last: { ...last(6), verdict: null }, note: "" }), { tries: 2, good: 6 });
});
