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
import { Resvg } from "@resvg/resvg-js";
import { walkSvg } from "../app/cutting/draw.ts";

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

test("a new animation leaves nothing behind from the old one", async () => {
  const ae = fakeAe({ file, width: 200, height: 300 }), desk = new SpriteDesk(ae.run, join(dir, "again"));
  const extra = { ...draft, parts: [...draft.parts, { name: "Hair", parent: "Head", joint: [100, 50], at: [100, 50], show: [2] }] } as Draft;
  await desk.map(file, (desk.test(file, extra).info as { guideId: string }).guideId);
  const hair = () => ae.comps()[0]!.layer("Hair").property("ADBE Transform Group").property("ADBE Rotate Z");
  await desk.animate(file, false, { action: "nod", frames: 24, loop: true, keys: [{ at: 0 }, { at: 0.5, angles: { Hair: 10 } }] });
  assert.ok(hair().numKeys > 0);
  await desk.animate(file, true);
  assert.deepEqual([hair().numKeys, hair().expression, hair().data], [0, "", 0], "the walk doesn't use the hair, so it goes back to rest");
});

const swappable = { ...draft, parts: [...draft.parts.map((p) => p.name === "Head" ? { ...p, looks: "as normal" } : p), { name: "Head spare", swap: "Head", looks: "turned", joint: [100, 64], turn: 180, flip: true, show: [2] }] } as Draft;

test("a spare drawing takes a part's place, only while the motion says so", async () => {
  const ae = fakeAe({ file, width: 200, height: 300 }), desk = new SpriteDesk(ae.run, join(dir, "swaps"));
  await desk.map(file, (desk.test(file, swappable).info as { guideId: string }).guideId);
  const comp = ae.comps()[0]!, get = (name: string, what: string) => comp.layer(name).property("ADBE Transform Group").property(what);
  const names = comp.all.map((l) => l.name);
  assert.equal(names.indexOf("Head spare"), names.indexOf("Head") + 1, "it sits right behind the part it replaces");
  assert.equal(comp.layer("Head spare").parent, comp.layer("Torso"));
  assert.equal(JSON.stringify(["ADBE Opacity", "ADBE Rotate Z", "ADBE Scale"].map((w) => get("Head spare", w).data)), "[0,180,[-100,100]]", "hidden until it is needed");
  const plan = { action: "look", frames: 24, loop: false, keys: [{ at: 0 }, { at: 0.5, angles: { Head: 10 }, swaps: { Head: "Head spare" } }, { at: 0.75, swaps: { Head: "Head" } }, { at: 1, angles: { Head: 0 } }] };
  await desk.animate(file, false, plan);
  const at = (name: string, what: string, frame: number) => get(name, what).data[frame / 2];
  assert.deepEqual([10, 12, 16, 18].map((f) => [at("Head", "ADBE Opacity", f), at("Head spare", "ADBE Opacity", f)]), [[100, 0], [0, 100], [0, 100], [100, 0]]);
  assert.equal(at("Head spare", "ADBE Rotate Z", 12), 190, "it turns with the part it replaces");
  await desk.animate(file, true);
  assert.deepEqual(["Head", "Head spare"].map((n) => [get(n, "ADBE Opacity").numKeys, get(n, "ADBE Opacity").data]), [[0, 100], [0, 0]], "a walk brings the normal drawing back");
  assert.equal(get("Head spare", "ADBE Rotate Z").data, 180);
  await assert.rejects(desk.testMotion(file, { ...plan, keys: [{ at: 0, swaps: { Head: "Hat" } }] }), /can't become "Hat"\. Choose from: Head, Head spare/);
  await assert.rejects(desk.testMotion(file, { ...plan, keys: [{ at: 0, swaps: { Torso: "Hat" } }] }), /no other drawings/);
  assert.throws(() => desk.test(file, { ...draft, parts: [...draft.parts, { name: "Tail spare", swap: "Tail", joint: [100, 64], show: [2] }] } as Draft), /isn't one of the character's parts/);
});

test("the test picture shows a close-up of every spare drawing", () => {
  const art = readArtwork(file), picture = new Resvg(walkSvg(art, completeGuide(swappable, art, "blocky.ai"))).render(), { pixels, width, height } = picture;
  assert.equal(height, 1350, "a third row");
  // Each close-up is a head on a torso, so its cell must have plenty that isn't background.
  const drawn = (cell: number) => { let n = 0; for (let y = 910; y < 1290; y += 4) for (let x = cell * 360 + 4; x < cell * 360 + 356; x += 4) if (pixels[(y * width + x) * 4 + 1] !== pixels[(1340 * width + 1790) * 4 + 1]) n++; return n; };
  assert.ok(drawn(0) > 300 && drawn(1) > 300, `${drawn(0)} and ${drawn(1)}`);
  assert.equal(drawn(2), 0);
});

test("the judge hears which hands are showing and which others there are", async () => {
  const ae = fakeAe({ file, width: 200, height: 300 }), heard: (string | undefined)[] = [];
  const desk = new SpriteDesk(ae.run, join(dir, "hands"), async (_, __, hands) => { heard.push(hands); return null; });
  const hand = { joint: [75, 150], show: [7] };
  const withHands = { ...draft, parts: [...draft.parts, { name: "Near Hand", parent: "Near Forearm", at: [75, 150], looks: "fist", ...hand }, { name: "Near Hand open palm", swap: "Near Hand", ...hand }] } as Draft;
  await desk.map(file, (desk.test(file, withHands).info as { guideId: string }).guideId);
  const wave = (swaps?: Record<string, string>) => ({ action: "wave", frames: 24, loop: false, keys: [{ at: 0 }, { at: 0.5, swaps }] });
  await desk.testMotion(file, wave());
  await desk.testMotion(file, wave({ "Near Hand": "Near Hand open palm" }));
  assert.match(heard[0]!, /Near Hand: shows fist\. Could also be: open palm\./);
  assert.match(heard[1]!, /Near Hand: shows fist, then open palm\./);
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

test("limits stop the testing in code, and the best version is chosen by itself", async () => {
  const ae = fakeAe({ file, width: 200, height: 300 });
  const go = async (name: string, scores: number[], limits: { tries: number; good: number }) => {
    const verdicts = [...scores], home = join(dir, name);
    const judge = async () => { const overall = verdicts.shift(); return overall ? { readable: 5, weight: 5, appeal: 5, polish: 5, overall, flaw: "x", strength: "y" } : null; };
    const desk = new SpriteDesk(ae.run, home, judge, limits);
    await desk.map(file, (desk.test(file, draft).info as { guideId: string }).guideId);
    let tests = 0, final = false;
    while (!final) final = !!((await desk.testMotion(file, { action: `try ${++tests}`, frames: 24, loop: true, keys: [{ at: 0 }] })).info as any).final;
    await assert.rejects(desk.testMotion(file, { action: "more", frames: 24, loop: true, keys: [{ at: 0 }] }), /Testing is over/);
    return [tests, desk.chosen(file)!.action];
  };
  assert.deepEqual(await go("good", [6, 9], { tries: 2, good: 6 }), [1, "try 1"], "a good first version is shown at once");
  assert.deepEqual(await go("poor", [5, 4], { tries: 2, good: 6 }), [2, "try 1"], "the best one wins, not the last");
  assert.deepEqual(await go("none", [], { tries: 2, good: 6 }), [1, "try 1"], "no judge, no waiting");
  const broken = new SpriteDesk(ae.run, join(dir, "good"), undefined, { tries: 2, good: 6 });
  for (let i = 0; i < 10; i++) await assert.rejects(broken.testMotion(file, { action: "x", frames: 24, loop: true, keys: [{ at: 0.5 }] }), /first key/);
  await assert.rejects(broken.testMotion(file, { action: "x", frames: 24, loop: true, keys: [{ at: 0 }] }), /last test/);
});

test("stops testing cuts in code, but guides with mistakes don't count", async () => {
  const ae = fakeAe({ file, width: 200, height: 300 }), desk = new SpriteDesk(ae.run, join(dir, "quick"), undefined, undefined, 2);
  assert.throws(() => desk.test(file, { ...draft, parts: [] }));
  assert.match((desk.test(file, draft).info as any).next, /test again/);
  assert.match((desk.test(file, draft).info as any).next, /last test/);
  assert.throws(() => desk.test(file, draft), /map_character now[^]*guide-1 or guide-2/);
  await desk.map(file, "guide-1");
});

test("remembers the motion a character has now, until it is cut again", () => {
  const desk = new SpriteDesk(async () => null, join(dir, "memory")), motion = { action: "wave", plan: { action: "wave", frames: 24, loop: true, keys: [{ at: 0 }] }, verdict: null };
  assert.equal(desk.last(file), undefined);
  desk.remember(file, motion);
  assert.equal(desk.last(file)!.action, "wave");
  assert.equal(desk.last("other.ai"), undefined);
  desk.startFresh();
  assert.equal(desk.last(file), undefined);
});

test("reviews the motion a character has now, with its picture", async () => {
  const ae = fakeAe({ file, width: 200, height: 300 }), seen: string[] = [];
  const verdict = { readable: 5, weight: 5, appeal: 5, polish: 5, overall: 5, flaw: "x", strength: "y" };
  const desk = new SpriteDesk(ae.run, join(dir, "review"), async (picture, action) => { assert.ok(existsSync(picture)); seen.push(action); return verdict; });
  const motion = { action: "wave", plan: { action: "wave", frames: 24, loop: true, keys: [{ at: 0 }] }, verdict: null };
  assert.equal(await desk.review(file, motion), null, "nothing to look at before it is cut");
  await desk.map(file, (desk.test(file, draft).info as { guideId: string }).guideId);
  assert.equal(await desk.review(file, motion), verdict);
  assert.deepEqual(seen, ["wave"]);
});
