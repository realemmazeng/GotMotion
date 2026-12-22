import assert from "node:assert/strict";
import { test } from "node:test";
import { progress, run } from "../app/agent/run.ts";
import { work } from "../app/panel/worker.ts";

function setup(files: string[], answers: string[], { saved = false, animated = false } = {}) {
  const said: string[] = [], did: string[] = [];
  const guides = new Set(saved ? files : []);
  const desk = {
    find: async () => ({ info: { sprites: files.map((file) => ({ file, savedGuide: guides.has(file) ? "Hero" : null })) } }),
    map: async (file: string) => { did.push(`map ${file}`); return { info: { comp: "Hero", layers: 12 } }; },
    chosen: () => undefined, refused: () => undefined, verdict: () => undefined, forget: () => {}, startFresh: () => guides.clear(),
    animate: async (file: string, replace = false) => {
      if (animated && !replace) throw new Error("It is already animated. Ask the user before replacing that animation.");
      did.push(`walk ${file}${replace ? " replace" : ""}`);
      return { info: {} };
    },
  };
  const go = (works = true) => run(desk, async (file) => { did.push(`cut ${file}`); if (works) guides.add(file); }, {
    say: (t) => said.push(t),
    ask: async () => { assert.ok(answers.length, "asked too many questions"); return answers.shift()!; },
  });
  const job = async (replace: string) => {
    let end = "";
    await work(`j1\nwalk\n${replace}\n${files[0]}`, desk, async (file) => { did.push(`cut ${file}`); guides.add(file); }, async () => { throw new Error("plain walk never asks Claude"); }, (id, state, steps) => { end = `${id} ${state} ${steps.join("\n")}`; });
    return end;
  };
  return { go, job, did, said: () => said.join("\n") };
}

test("pick a file, cut it up, name the animation, done", async () => {
  const t = setup(["C:\\a\\one.ai", "C:\\a\\two.ai"], ["9", "two", "2", "jump", "Walk please"]);
  await t.go();
  assert.deepEqual(t.did, ["cut C:\\a\\two.ai", "map C:\\a\\two.ai", "walk C:\\a\\two.ai"]);
  assert.match(t.said(), /1\. one\.ai\n {2}2\. two\.ai/);
  assert.match(t.said(), /number from 1 to 2[^]*can't do that one yet[^]*Done/);
});

test("says so when there is nothing to animate", async () => {
  const t = setup([], []);
  await t.go();
  assert.deepEqual(t.did, []);
  assert.match(t.said(), /No sprite sheets found/);
});

test("cuts fresh even when an earlier cut exists, and asks before replacing an animation", async () => {
  const keep = setup(["a.ai"], ["1", "walk", "n"], { saved: true, animated: true });
  await keep.go();
  assert.deepEqual(keep.did, ["cut a.ai", "map a.ai"], "an old cut is never reused");
  assert.doesNotMatch(keep.said(), /already cut up/);
  const swap = setup(["a.ai"], ["1", "walk", "y"], { saved: true, animated: true });
  await swap.go();
  assert.deepEqual(swap.did, ["cut a.ai", "map a.ai", "walk a.ai replace"]);
});

test("stops if the cutting agent didn't finish", async () => {
  const t = setup(["a.ai"], ["1"]);
  await assert.rejects(t.go(false), /couldn't cut this one up/);
  assert.deepEqual(t.did, ["cut a.ai"]);
});

test("shows the agent's work in plain words", () => {
  const seen = { tests: 0 };
  const line = (name: string, input = {}) => JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name: `mcp__gotmotion__${name}`, input }] } });
  assert.match(progress(line("look_at_sprite"), seen)!, /Studying/);
  assert.match(progress(line("test_cutting_guide"), seen)!, /Testing the cuts/);
  assert.match(progress(line("test_cutting_guide"), seen)!, /testing again \(2\)/);
  assert.equal(progress("not json", seen), null);
});

test("the panel's worker does the whole job without asking anything", async () => {
  const t = setup(["a.ai"], []);
  assert.match(await t.job("keep"), /^j1 done [^]*Done/);
  assert.deepEqual(t.did, ["cut a.ai", "map a.ai", "walk a.ai"]);
  const old = setup(["a.ai"], [], { saved: true, animated: true });
  assert.match(await old.job("keep"), /^j1 replace /);
  assert.deepEqual(old.did, ["cut a.ai", "map a.ai"], "every job cuts fresh");
  assert.match(await old.job("replace"), /^j1 done /);
});
