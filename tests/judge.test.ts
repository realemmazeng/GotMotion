// Reading the judge's reply, and showing its score while Claude works.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readVerdict } from "../app/agent/judge.ts";
import { readResults } from "../app/agent/run.ts";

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

test("finds the judge's score in what the tools answered", () => {
  const result = (info: object) => [{ type: "tool_result" as const, tool_use_id: "t", content: [{ type: "text" as const, text: JSON.stringify(info) }] }];
  assert.equal(readResults(result({ planId: "plan-1", judge: good })).score, 6);
  assert.equal(readResults(result({ planId: "plan-1" })).score, undefined, "no judge, no score");
});
