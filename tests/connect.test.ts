// Runs the connect script and its panel in a tiny simulated After Effects.
import assert from "node:assert/strict";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { connectScript } from "../app/panel/connect.ts";

function open({ version = "24.0x55", starts = true, canWrite = true, sprites = ["C:/art/hero.ai"], world = {} as any } = {}) {
  const alerts: string[] = [], disk: Record<string, string> = { "C:/p/start.cmd": "" }, launched: string[] = [];
  let now = 1_000_000, win: any, tasks = 0;
  class FootageItem { file: any; constructor(p: string) { this.file = { name: p.split("/").at(-1), fsName: p }; } }
  const widget = (type: string, _: unknown, text: any) => {
    const items: any[] = [];
    let at: number | null = null;
    return { type, text, items, enabled: true, preferredSize: {}, graphics: { PenType: { SOLID_COLOR: 0 }, newPen: () => "red" }, add: (kind: string, a: any, b: any) => (type === "dropdownlist" ? items.push({ text: a, index: items.length }) : make(kind, a, b)),
      removeAll() { items.length = 0; at = null; }, get selection() { return at === null ? null : items[at]; }, set selection(i: any) { at = i; } } as any;
  };
  const all: any[] = [];
  const make = (...a: [string, any, any]) => { const x = widget(...a); all.push(x); return x; };
  class Window { shown = false; constructor() { win = this; } add = make; addEventListener() {} center() {} show() { this.shown = true; } close() { this.shown = false; } }
  class File {
    p: string; constructor(p: string) { this.p = p; }
    get exists() { return this.p.endsWith("agent.jsx") || this.p in disk; }
    remove() { delete disk[this.p]; } open() { return true; } close() {} read() { return disk[this.p]; } write(t: string) { disk[this.p] = t; } execute() { launched.push(this.p); return true; }
  }
  const Folder = class { getFiles() { return [{ fsName: "C:/t/runtime/instances/ae-frozen" }]; } };
  disk["C:/t/runtime/instances/ae-frozen/heartbeat.json"] = "busy";
  class Clock extends Date { getTime() { return now; } }
  const project = { get numItems() { return sprites.length; }, item: (i: number) => new FootageItem(sprites[i - 1]!) };
  runInNewContext(connectScript("C:\\a\\agent.jsx", "C:\\t", "C:\\t\\runtime", "C:\\p"), {
    app: { version, project, scheduleTask: () => ++tasks, cancelTask() {} }, alert: (t: string) => alerts.push(t), File, Folder, FootageItem, Window, Date: Clock,
    $: { global: world, evalFile() { if (starts) world.AE_MCP_AGENT = { ticks: 0, tick() { this.ticks++; this.state.lastHeartbeatAt = now; }, state: { taskId: 7, lastHeartbeatAt: now, dir: canWrite ? "x" : null }, stop() { world.stopped = true; } }; } },
  });
  const [files, action, button] = ["dropdownlist", "edittext", "button"].map((type) => all.find((x) => x.type === type));
  const warning = all.filter((x) => x.type === "statictext").at(-2);
  const log = all.filter((x) => x.type === "statictext").at(-1);
  return { alerts, world, disk, launched, win, files, action, warning, button, log, sprites, wait: (ms: number) => { now += ms; },
    status: (state: string, beat: number, text: string) => { disk["C:/p/status.txt"] = [disk["C:/p/job.txt"]!.split("\n")[0], state, beat, text].join("\n"); world.GOTMOTION.poll(); } };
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

test("one click hands over the job and shows the progress", () => {
  const p = open();
  p.button.onClick();
  assert.match(p.disk["C:/p/job.txt"]!, /^job\d+\nwalk\nkeep\nC:\/art\/hero\.ai$/);
  assert.deepEqual(p.launched, ["C:/p/start.cmd"]);
  assert.equal(p.button.enabled, false);
  p.button.onClick();
  assert.equal(p.launched.length, 1, "a second click must not start a second job");
  p.status("working", 1, "Testing the cuts");
  assert.equal(p.log.text, "Testing the cuts");
  p.status("done", 2, "Done.");
  assert.equal(p.log.text, "Done.");
  assert.equal(p.button.enabled, true);
});

test("sends whatever action was typed, on one line", () => {
  const p = open();
  p.action.text = "  Sneaky\n  WALK ";
  p.action.onChanging();
  p.button.onClick();
  assert.match(p.disk["C:/p/job.txt"]!, /^job\d+\nsneaky walk\nkeep\n/);
});

test("notes unknown words in red, but only an empty box turns Animate off", () => {
  const p = open();
  assert.equal(p.warning.graphics.foregroundColor, "red");
  const type = (text: string) => { p.action.text = text; p.action.onChanging(); };
  type("dance");
  assert.equal(p.warning.text, "");
  assert.equal(p.button.enabled, true);
  type("moonwalk");
  assert.match(p.warning.text, /don't recognise "moonwalk"[^]*Claude will try/);
  assert.equal(p.button.enabled, true, "Claude decides what is possible, not a word list");
  type(" ");
  assert.equal(p.warning.text, "");
  assert.equal(p.button.enabled, false);
  p.button.onClick();
  assert.deepEqual(p.launched, [], "an empty box never starts a job");
  type("walk");
  assert.equal(p.button.enabled, true);
});

test("doesn't guess between characters, and says when there are none", () => {
  const two = open({ sprites: ["C:/a.ai", "C:/b.ai"] });
  assert.equal(two.files.selection, null);
  assert.equal(two.button.enabled, false);
  assert.match(two.log.text, /Choose which/);
  const none = open({ sprites: ["C:/photo.png"] });
  assert.match(none.log.text, /Import a \.ai/);
  none.sprites.push("C:/new.ai");
  none.win.onActivate();
  assert.equal(none.button.enabled, true);
});

test("replaces an old walk only after a second click", () => {
  const p = open();
  p.button.onClick();
  p.status("replace", 1, "Already has a walk.");
  assert.equal(p.button.text, "Replace the old animation");
  p.wait(1000);
  p.button.onClick();
  assert.match(p.disk["C:/p/job.txt"]!, /\nreplace\n/);
  assert.equal(p.button.text, "Animate");
});

test("revives a dropped connection, and notices a worker that died", () => {
  const p = open();
  p.wait(20_000);
  p.win.onActivate();
  assert.equal(p.world.AE_MCP_AGENT.ticks, 1);
  p.button.onClick();
  p.wait(61_000);
  p.world.GOTMOTION.poll();
  assert.match(p.log.text, /agent stopped/);
  assert.equal(p.button.enabled, true);
});
