// Runs the connect script and its panel in a tiny simulated After Effects.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { connectScript } from "../app/panel/connect.ts";
import { mascot, MOODS } from "../app/panel/look.ts";
import { toPng } from "../app/cutting/draw.ts";
import { play, wav } from "../app/panel/sound.ts";

function open({ version = "24.0x55", starts = true, canWrite = true, sprites = ["C:/art/hero.ai"], world = {} as any } = {}) {
  const alerts: string[] = [], disk: Record<string, string> = { "C:/p/start.cmd": "", ...Object.fromEntries(MOODS.map((m) => [`C:/p/${m}.png`, ""])) }, launched: string[] = [];
  let now = 1_000_000, win: any, tasks = 0;
  class FootageItem { file: any; constructor(p: string) { this.file = { name: p.split("/").at(-1), fsName: p }; } }
  const widget = (type: string, _: unknown, text: any) => {
    return { type, text, enabled: true, visible: true, preferredSize: {}, set textselection(t: string) { this.text += t; }, addEventListener() {}, add: (kind: string, a: any, b: any) => make(kind, a, b) } as any;
  };
  const all: any[] = [];
  const make = (...a: [string, any, any]) => { const x = widget(...a); all.push(x); return x; };
  class Window { shown = false; constructor() { win = this; } add = make; addEventListener() {} center() {} show() { this.shown = true; } close() { this.shown = false; } }
  class File {
    p: string; constructor(p: string) { this.p = p; }
    get exists() { return this.p.endsWith("agent.jsx") || this.p in disk; }
    remove() { return delete disk[this.p]; } open() { return true; } close() {} read() { return disk[this.p]; } write(t: string) { disk[this.p] = t; } execute() { launched.push(this.p); return true; }
  }
  const Folder = class { getFiles() { return [{ fsName: "C:/t/runtime/instances/ae-frozen" }]; } };
  disk["C:/t/runtime/instances/ae-frozen/heartbeat.json"] = "busy";
  class Clock extends Date { getTime() { return now; } }
  const project = { get numItems() { return sprites.length; }, item: (i: number) => new FootageItem(sprites[i - 1]!) };
  runInNewContext(connectScript("C:\\a\\agent.jsx", "C:\\t", "C:\\t\\runtime", "C:\\p"), {
    app: { version, project, scheduleTask: () => ++tasks, cancelTask() {} }, alert: (t: string) => alerts.push(t), File, Folder, FootageItem, Window, Date: Clock,
    $: { global: world, evalFile() { if (starts) world.AE_MCP_AGENT = { ticks: 0, tick() { this.ticks++; this.state.lastHeartbeatAt = now; }, state: { taskId: 7, lastHeartbeatAt: now, dir: canWrite ? "x" : null }, stop() { world.stopped = true; } }; } },
  });
  const [chat, input] = all.filter((x) => x.type === "edittext"), progress = all.filter((x) => x.type === "statictext")[1], doll = all.find((x) => x.type === "image");
  const buttons = all.filter((x) => x.type === "button"), send = buttons.pop();
  return { all, doll, alerts, world, disk, launched, win, chat, input, progress, send, sprites, wait: (ms: number) => { now += ms; },
    offers: () => buttons.filter((b) => b.visible).map((b) => b.text),
    click: (label: string) => { const b = buttons.find((x) => x.visible && x.text === label); assert.ok(b, `no button "${label}"`); b.onClick(); },
    type: (text: string) => { input.text = text; send.onClick(); },
    /** The newest message in the chat. */
    last: () => chat.text.trim().split(/\n\n(?=GotMotion: |You: )/).at(-1),
    job: () => disk["C:/p/job.txt"]!.split("\n").slice(1),
    status: (state: string, beat: number, text: string, ideas = "") => { disk["C:/p/status.txt"] = [disk["C:/p/job.txt"]!.split("\n")[0], state, beat, ideas, text].join("\n"); world.GOTMOTION.poll(); } };
}

test("connects and opens the panel, and running it again starts fresh", () => {
  const a = open();
  assert.deepEqual(a.alerts, []);
  assert.equal(a.win.shown, true);
  assert.equal(a.world.AE_MCP_AGENT_MAILBOX, "C:/t/runtime");
  assert.equal("C:/t/runtime/instances/ae-frozen/heartbeat.json" in a.disk, false, "a frozen connection must not linger");
  const old = a.world.AE_MCP_AGENT, b = open({ world: a.world });
  assert.equal(a.win.shown, false);
  assert.equal(b.win.shown, true);
  assert.equal(b.world.stopped, true);
  assert.notEqual(b.world.AE_MCP_AGENT, old);
});

test("refuses After Effects 2020 and says so when it can't start", () => {
  const old = open({ version: "17.0x555" });
  assert.match(old.alerts.join(), /2024 or later/);
  assert.deepEqual(old.world, {});
  assert.match(open({ starts: false }).alerts.join(), /did not start/);
  assert.match(open({ canWrite: false }).alerts.join(), /Allow Scripts to Write Files/);
});

const HERO = "C:/art/hero.ai";

test("cuts the character up first, and only then asks for an animation", () => {
  const p = open();
  assert.match(p.chat.text, /I can cut up[^]*I can't use PNG[^]*I found hero\.ai/);
  assert.deepEqual(p.offers(), ["hero.ai"]);
  p.click("hero.ai");
  assert.deepEqual(p.job(), ["cut", "", "keep", HERO]);
  assert.deepEqual(p.launched, ["C:/p/start.cmd"]);
  assert.deepEqual(p.offers(), [], "nothing to click while it works");
  p.type("wave");
  assert.equal(p.launched.length, 1, "typing must not start a second job");
  p.wait(65_000);
  p.status("working", 1, "Testing the cuts");
  assert.equal(p.progress.text, "Testing the cuts... 1:05");
  p.status("done", 2, "I cut it into 12 moving parts.\nIt can't turn around.", "wave|jump|cheer");
  assert.match(p.last(), /12 moving parts\.\nIt can't turn around\.[^]*What should it do\?/);
  assert.match(p.progress.text, /Ready/);
  assert.deepEqual(p.offers(), ["wave", "jump", "cheer", "Another character"]);
  p.click("wave");
  assert.deepEqual(p.job(), ["animate", "wave", "keep", HERO]);
  p.status("done", 1, "Done!");
  p.type("Can you make her  WALK, please?");
  assert.deepEqual(p.job(), ["animate", "walk", "again", HERO], "a second action replaces the first without planning it twice");
});

test("lets you type which character, and never guesses", () => {
  const p = open({ sprites: ["C:/red hair.ai", "C:/blue hair.ai", "C:/dog.ai"] });
  assert.match(p.last(), /Which one[^]*1\. red hair\.ai\n {2}2\. blue hair\.ai/);
  for (const text of ["hair", "yes", "9", "cat"]) { p.type(text); assert.deepEqual(p.launched, [], text); }
  p.type("cut up the Blue Hair one please");
  assert.deepEqual(p.job(), ["cut", "", "keep", "C:/blue hair.ai"]);
  const one = open();
  one.type("yes");
  assert.deepEqual(one.job(), ["cut", "", "keep", HERO]);
  const number = open({ sprites: ["C:/a.ai", "C:/b.ai"] });
  number.type("2");
  assert.deepEqual(number.job(), ["cut", "", "keep", "C:/b.ai"]);
});

test("waits for a character to be imported", () => {
  const p = open({ sprites: ["C:/photo.png"] });
  assert.match(p.last(), /Import a \.ai/);
  p.sprites.push("C:/new.ai");
  p.win.onActivate();
  assert.deepEqual(p.offers(), ["new.ai"]);
  const before = p.chat.text;
  p.win.onActivate();
  assert.equal(p.chat.text, before, "clicking the window again doesn't repeat the question");
});

test("answers what it can do, cuts again, and switches character", () => {
  const p = open({ sprites: ["C:/a.ai", "C:/b.ai"] });
  p.type("What can you do?");
  assert.match(p.last(), /I can cut up/);
  p.type("a");
  p.status("done", 1, "Cut.");
  assert.deepEqual(p.offers(), ["walk", "wave", "jump", "Another character"], "falls back to simple ideas");
  p.type("cut it again");
  assert.deepEqual(p.job(), ["cut", "", "keep", "C:/a.ai"]);
  p.status("done", 1, "Cut.");
  p.click("Another character");
  assert.match(p.last(), /Which one/);
  assert.deepEqual(p.offers(), ["a.ai", "b.ai"]);
});

test("asks before replacing an old animation", () => {
  const start = () => { const p = open(); p.type("yes"); p.status("done", 1, "Cut."); p.type("moonwalk"); p.status("replace", 1, "Already animated. Replace?"); return p; };
  const yes = start();
  assert.match(yes.chat.text, /don't recognise "moonwalk"[^]*I'll try/);
  yes.type("hmm");
  assert.match(yes.last(), /yes or no/);
  yes.click("Yes, replace it");
  assert.deepEqual(yes.job(), ["animate", "moonwalk", "replace", HERO]);
  const no = start();
  no.click("No, keep it");
  assert.equal(no.launched.length, 2, "nothing new starts");
  no.type("wave");
  assert.deepEqual(no.job(), ["animate", "wave", "again", HERO]);
});

test("a failed cut goes back to choosing, and a failed animation keeps the cut", () => {
  const p = open();
  p.type("yes");
  p.status("failed", 1, "I had to stop: no figure.");
  assert.match(p.chat.text, /no figure/);
  assert.deepEqual(p.offers(), ["hero.ai"]);
  p.type("yes");
  p.status("done", 1, "Cut.");
  p.type("turn around");
  p.status("failed", 1, "Can't animate it.\nMissing: a back view.");
  assert.match(p.last(), /Missing: a back view\.[^]*What else/);
  p.type("wave");
  assert.deepEqual(p.job(), ["animate", "wave", "keep", HERO]);
});

test("revives a dropped connection, and notices a worker that died", () => {
  const p = open();
  p.wait(20_000);
  p.win.onActivate();
  assert.equal(p.world.AE_MCP_AGENT.ticks, 1);
  p.type("yes");
  p.wait(61_000);
  p.world.GOTMOTION.poll();
  assert.match(p.chat.text, /stopped unexpectedly/);
  assert.equal(p.send.enabled, true);
});

test("tries again when Windows doesn't start the worker, but never once it has answered", () => {
  const p = open(), later = (ms: number) => { p.wait(ms); p.world.GOTMOTION.poll(); return p.launched.length; };
  p.type("yes");
  assert.deepEqual([later(5000), later(4000), later(1000), later(7000), later(9000)], [1, 2, 2, 3, 3]);
  const q = open();
  q.type("yes");
  q.status("working", 1, "Looking");
  q.wait(9000);
  q.world.GOTMOTION.poll();
  assert.equal(q.launched.length, 1);
});

test("offers to make its own animations better, but not the built-in walk", () => {
  const p = open();
  p.type("yes");
  p.status("done", 1, "Cut.", "wave|jump|cheer");
  p.type("make it better");
  assert.match(p.last(), /nothing to improve yet/);
  p.type("walk");
  p.status("done", 1, "Done!");
  assert.deepEqual(p.offers(), ["wave", "jump", "cheer", "Another character"]);
  p.type("better");
  assert.match(p.last(), /built-in walk[^]*"happy walk"/);
  p.type("wave");
  p.status("done", 1, "Done!");
  assert.deepEqual(p.offers(), ["Make it better", "wave", "jump", "Another character"]);
  p.click("Make it better");
  assert.deepEqual(p.job(), ["better", "", "again", HERO]);
  p.status("done", 1, "Done!");
  p.type("Make it better: swing the arm higher");
  assert.deepEqual(p.job(), ["better", "swing the arm higher", "again", HERO]);
});

test("the mascot snips while cutting, and shows how it went", () => {
  const p = open(), face = () => p.doll.image.p;
  p.type("yes");
  const seen = [1, 2].map((n) => { p.status("working", n, "Testing the cuts"); return face(); });
  assert.deepEqual(seen.sort(), ["C:/p/snap.png", "C:/p/snip.png"]);
  p.status("done", 3, "Cut.");
  assert.equal(face(), "C:/p/proud.png");
  p.type("wave");
  p.status("failed", 1, "No.");
  assert.equal(face(), "C:/p/oops.png");
  for (const mood of MOODS) assert.equal(toPng(mascot(mood)).toString("latin1", 1, 4), "PNG");
});

test("draws round buttons, and falls back to plain ones", () => {
  const p = open(), send = p.send, drawn: string[] = [];
  const tools = { BrushType: {}, PenType: {}, newBrush: () => 1, newPen: () => 1, newPath() {}, ellipsePath() {}, rectPath() {}, fillPath() {}, measureString: () => [30, 12] };
  Object.assign(send, { size: [72, 28], graphics: { ...tools, drawString: (t: string) => drawn.push(t) } });
  send.onDraw({ mouseOver: true });
  assert.deepEqual(drawn, ["Send"]);
  send.graphics = { drawOSControl: () => drawn.push("plain") };
  send.onDraw();
  assert.deepEqual(drawn, ["Send", "plain"]);
  assert.equal(send.onDraw, null);
});

test("sounds can be muted from the chat", async () => {
  const p = open();
  p.type("Mute");
  assert.match(p.last(), /Sounds are off\. Type "unmute"/);
  assert.ok("C:/p/muted.txt" in p.disk);
  assert.deepEqual(p.launched, [], "it isn't mistaken for a character");
  p.type("turn sounds on");
  assert.match(p.last(), /Sounds are on/);
  assert.equal("C:/p/muted.txt" in p.disk, false);
  const folder = mkdtempSync(join(tmpdir(), "gotmotion-"));
  try {
    assert.equal(await play(folder, "done"), false, "a missing sound is skipped");
    writeFileSync(join(folder, "done.wav"), wav("done"));
    writeFileSync(join(folder, "muted.txt"), "");
    assert.equal(await play(folder, "done"), false, "muted means silent");
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test("the sounds are valid, audible and never clip or click", () => {
  for (const sound of ["done", "oops"] as const) {
    const file = wav(sound), levels = Array.from({ length: (file.length - 44) / 2 }, (_, i) => Math.abs(file.readInt16LE(44 + i * 2)));
    assert.equal(file.toString("latin1", 0, 4) + file.toString("latin1", 8, 12), "RIFFWAVE");
    assert.equal(file.readUInt32LE(40), file.length - 44);
    const peak = levels.reduce((a, b) => Math.max(a, b));
    assert.ok(peak > 4000 && peak < 32767, `${sound} peaks at ${peak}`);
    assert.ok(levels[0]! < 200 && levels.at(-1)! < 200);
  }
});
