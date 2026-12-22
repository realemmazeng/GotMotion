// Reading the judge's reply, and showing its score while Claude works.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readVerdict } from "../app/agent/judge.ts";
import { progress } from "../app/agent/run.ts";

const good = { readable: 7, weight: 5, appeal: 6, polish: 4, overall: 6, flaw: "Let the hand arrive a beat after the forearm.", strength: "Strong silhouette" };

test("reads a verdict, even with words around it", () => {
  assert.deepEqual(readVerdict(JSON.stringify(good)), good);
  assert.deepEqual(readVerdict(`Here is my review:\n${JSON.stringify(good)}\nThanks.`), good);
});

test("refuses verdicts that are broken or out of range", () => {
  assert.equal(readVerdict("I liked it a lot"), null);
  assert.equal(readVerdict(JSON.stringify({ ...good, overall: 11 })), null);
  assert.equal(readVerdict(JSON.stringify({ ...good, flaw: "" })), null);
  assert.equal(readVerdict("{not json}"), null);
});

test("the panel shows the judge's score from the agent's work log", () => {
  const result = (info: object) => JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", content: [{ type: "text", text: JSON.stringify(info) }] }] } });
  assert.equal(progress(result({ planId: "plan-1", judge: good }), { tests: 0 }), "  The judge scored it 6/10");
  assert.equal(progress(result({ planId: "plan-1" }), { tests: 0 }), null, "no judge, no score line");
});
