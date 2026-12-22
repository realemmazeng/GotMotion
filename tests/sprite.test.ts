// Cuts up a made-up character through the same MCP tools the agent uses.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { deflateSync } from "node:zlib";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { readArtwork } from "../app/cutting/ai-shapes.ts";
import { completeGuide, type Draft } from "../app/cutting/guide.ts";
import { SpriteDesk } from "../app/agent/sprite.ts";
import { fakeAe } from "./fake-ae.ts";

const dir = mkdtempSync(join(tmpdir(), "gotmotion-"));
after(() => rmSync(dir, { recursive: true, force: true }));
const file = join(dir, "blocky.ai");
// Page is 200 x 300, measured from the bottom as in a real file. Legs are one piece each.
const boxes = [
  [0, 0, 200, 300], [80, 150, 40, 80], [85, 235, 30, 40], // paper, torso, head
  [85, 30, 12, 125], [103, 30, 12, 125], [85, 20, 22, 10], // legs, shoe
  [70, 185, 10, 40], [70, 145, 10, 42], // upper arm, forearm
];
const drawing = boxes.map((b, i) => `${i ? "0 0.5 0.5 0" : "0 0 0 0.2"} k ${b.join(" ")} re f\n`).join("");
const packed = deflateSync(Buffer.from(drawing)).toString("latin1");
writeFileSync(file, `%PDF-1.5\n1 0 obj <</MediaBox[0 0 200 300]>> endobj\n2 0 obj <</Filter/FlateDecode>> stream\n${packed}\nendstream endobj`, "latin1");

const above: [number, number][] = [[60, 130], [140, 130], [140, 212], [60, 212]];
const below: [number, number][] = [[60, 204], [140, 204], [140, 280], [60, 280]];
const side = (s: string, x: number) => [
  { name: `${s} Upper Arm`, parent: "Torso", joint: [75, 80], at: [x, 80], show: [6] },
  { name: `${s} Forearm`, parent: `${s} Upper Arm`, joint: [75, 114], at: [75, 114], end: [75, 150], show: [7] },
  { name: `${s} Thigh`, parent: "Torso", joint: [91, 150], at: [x + 4, 148], show: [3], clip: above },
  { name: `${s} Shin`, parent: `${s} Thigh`, joint: [91, 208], at: [91, 208], show: [3], clip: below },
  { name: `${s} Foot`, parent: `${s} Shin`, joint: [91, 268], at: [91, 266], show: [5] },
];
const draft = {
  name: "Blocky", faces: "right",
  parts: [...side("Near", 92), { name: "Head", parent: "Torso", joint: [100, 64], at: [100, 70], show: [2] }, { name: "Torso", parent: null, show: [1] }, ...side("Far", 104)],
} as Draft;

test("reads page size, positions and ink colours", () => {
  const art = readArtwork(file);
  assert.deepEqual(art.page, [200, 300]);
  assert.deepEqual(art.shapes[1]!.paths[0]!.map((n) => n.p), [[80, 150], [120, 150], [120, 70], [80, 70]]);
  assert.deepEqual(art.shapes[1]!.color, [1, 0.5, 0.5]);
});

test("explains every mistake in a guide", () => {
  const art = readArtwork(file);
  const broken = (change: (d: Draft) => void) => { const d = structuredClone(draft); change(d); return () => completeGuide(d, art, "blocky.ai"); };
  const part = (d: Draft, name: string) => d.parts.find((p) => p.name === name)!;
  assert.throws(broken((d) => { d.parts = d.parts.filter((p) => p.name !== "Far Shin"); }), /"Far Shin" is missing/);
  assert.throws(broken((d) => { part(d, "Head").show = [99]; }), /"Head" uses 99/);
  assert.throws(broken((d) => { part(d, "Near Shin").joint = [10, 10]; }), /"Near Shin": joint 10,10 is not on the part/);
  assert.throws(broken((d) => { part(d, "Near Upper Arm").at = [180, 280]; }), /not on its parent's artwork/);
  assert.throws(broken((d) => { part(d, "Far Shin").at = [91, 190]; }), /different lengths/);
  assert.throws(broken((d) => { delete part(d, "Far Forearm").end; }), /needs "end"/);
  assert.throws(broken((d) => { d.parts.push({ name: "A", parent: "B", joint: [1, 1], at: [1, 1], show: [1] }, { name: "B", parent: "A", joint: [1, 1], at: [1, 1], show: [1] }); }), /in a circle/);
});

test("the agent can look at a sprite and test a guide through its tools", async () => {
  const client = new Client({ name: "test", version: "1" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: ["app/agent/server.ts"], env: { ...process.env, GOTMOTION_DEMO: "1", GOTMOTION_FILES: dir } as Record<string, string> }));
  try {
    const call = async (name: string, args: object) => {
      const r = await client.callTool({ name, arguments: args as Record<string, unknown> });
      const [text, image] = r.content as { text: string; data?: string }[];
      return { error: r.isError === true, text: text!.text, png: image?.data ? Buffer.from(image.data, "base64") : null };
    };
    assert.match(client.getInstructions()!, /Cutting up a sprite/);
    const seen = await call("look_at_sprite", { file, area: [60, 20, 140, 290] });
    assert.match(seen.text, /3 fill \[85,145,97,270\]/);
    assert.equal(seen.png!.toString("latin1", 1, 4), "PNG");
    assert.match((await call("look_at_sprite", { file: join(dir, "x.png") })).text, /only cut up vector/);
    const tested = await call("test_cutting_guide", { file, ...draft });
    assert.equal(tested.error, false, tested.text);
    assert.ok(tested.png!.length > 1000);
    assert.equal(existsSync(join(dir, "out", "cuts")), false, "testing must not save");
    const mapped = await call("map_character", { file, guideId: JSON.parse(tested.text).guideId });
    assert.match(mapped.text, /Demo mode has no After Effects/);
  } finally { await client.close(); }
});

test("find, map and animate a new character in After Effects", async () => {
  const ae = fakeAe({ file, width: 200, height: 300 }), home = join(dir, "live");
  const desk = new SpriteDesk(ae.run, home);
  assert.deepEqual((await desk.find()).info, { sprites: [{ file, savedGuide: null }] });
  await assert.rejects(desk.map(file), /no cutting guide/);
  const id = (d: Draft) => (desk.test(file, d).info as { guideId: string }).guideId;
  assert.equal(((await desk.map(file, id(draft))).info as any).layers, 12);
  assert.equal(((await desk.animate(file)).info as any).verified, true);
  assert.deepEqual((await new SpriteDesk(ae.run, home).find()).info, { sprites: [{ file, savedGuide: "Blocky" }] });
  await assert.rejects(desk.map(file, id({ ...draft, faces: "left" })), /already a different guide/);
  await assert.rejects(desk.map(join(dir, "other.ai"), id(draft)), /different file/);
});

test("a separate judge scores each motion from its picture alone, and the score is kept with the chosen plan", async () => {
  const ae = fakeAe({ file, width: 200, height: 300 }), home = join(dir, "judged"), shown: string[] = [];
  const verdict = { readable: 6, weight: 4, appeal: 5, polish: 3, overall: 5, flaw: "Bend the knees before the jump.", strength: "Clear arm arc" };
  const judge = async (picture: string, action: string) => { shown.push(`${action} ${existsSync(picture)}`); return verdict; };
  const desk = new SpriteDesk(ae.run, home, judge);
  await desk.map(file, (desk.test(file, draft).info as { guideId: string }).guideId);
  const plan = { action: "jump", frames: 24, loop: false, keys: [{ at: 0 }, { at: 0.5, lift: 0.3 }] };
  const tested = (await desk.testMotion(file, plan)).info as any;
  assert.deepEqual(shown, ["jump true"], "the judge gets the action and a picture that exists, never the plan");
  assert.equal(tested.judge.overall, 5);
  assert.match(tested.next, /judge scored it 5\/10/);
  desk.choose(file, tested.planId);
  assert.deepEqual(desk.verdict(file), verdict);
  await assert.rejects(desk.testMotion(file, { ...plan, keys: [{ at: 0, angles: { Tail: 5 } }] }), /no part called "Tail"/);
  assert.equal(shown.length, 1, "broken plans never reach the judge");
});
