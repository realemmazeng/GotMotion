// The web panel: its conversation, its link to the worker, and the script it runs in After Effects.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { runInNewContext } from "node:vm";
import { connectFunction } from "../app/panel/connect.ts";
import { hostScript, sharedScript } from "../app/panel/extension.ts";
import { hint, improve, wish } from "../app/panel/actions.ts";

/** Loads one of the page's scripts the way a browser would. */
const page = (name: string, extra = {}) => { const window: any = {}; runInNewContext(readFileSync(new URL(`../frontend/${name}`, import.meta.url), "utf8"), { window, setTimeout, ...extra }); return window; };

function open(names = ["hero.ai"], results: any[] = []) {
  const said: string[] = [], jobs: string[] = [], moods: string[] = [];
  let offers: string[] = [];
  const link = {
    characters: async () => names.map((name) => ({ name, file: `C:/${name}` })), mute: async () => true,
    run: async (j: any) => { jobs.push([j.kind, j.action, j.old, j.file].join(" ")); return { state: "done", text: "Done.", ideas: [], ...results.shift() }; },
  };
  const view = { say: (who: string, text: string) => said.push(`${who}: ${text}`), offer: (list: string[][]) => { offers = Array.from(list, ([label]) => label!); }, busy() {}, mood: (m: string) => moods.push(m) };
  return { chat: page("chat.js").createChat(link, view, { wish, hint, improve }), said, jobs, moods, names, offers: () => offers };
}

test("the web chat cuts first, then animates", async () => {
  const p = open(["hero.ai"], [{ ideas: ["wave", "cheer"] }]);
  await p.chat.open();
  assert.match(p.said.at(-1)!, /I found hero\.ai/);
  await p.chat.hear("hero.ai", "1");
  assert.deepEqual(p.offers(), ["wave", "cheer", "Another character"]);
  await p.chat.hear("wave");
  await p.chat.hear("Can you make him walk?");
  assert.deepEqual(p.jobs, ["cut  keep C:/hero.ai", "animate wave keep C:/hero.ai", "animate walk again C:/hero.ai"]);
});

test("the web chat never guesses, notices new characters, and asks before replacing", async () => {
  const p = open(["red hair.ai", "blue hair.ai"], [{}, { state: "replace", text: "Replace?" }, {}, { state: "failed", text: "No." }]);
  await p.chat.open();
  await p.chat.hear("hair");
  assert.deepEqual(p.jobs, []);
  p.names.push("dog.ai");
  await p.chat.refresh();
  assert.match(p.said.at(-1)!, /3\. dog\.ai/);
  const count = p.said.length;
  await p.chat.refresh();
  assert.equal(p.said.length, count, "it doesn't repeat itself");
  await p.chat.hear("the blue hair one");
  await p.chat.hear("jump");
  assert.deepEqual(p.offers(), ["Yes, replace it", "No, keep it"]);
  await p.chat.hear("Yes, replace it", "yes");
  await p.chat.hear("wave");
  assert.deepEqual(p.jobs.slice(1), ["animate jump keep C:/blue hair.ai", "animate jump replace C:/blue hair.ai", "animate wave again C:/blue hair.ai"]);
  assert.equal(p.moods.at(-1), "oops");
});

test("the web chat offers to make its own animations better", async () => {
  const p = open(["hero.ai"], [{ ideas: ["wave"] }]);
  await p.chat.open();
  await p.chat.hear("yes");
  await p.chat.hear("walk");
  assert.deepEqual(p.offers(), ["Make it better", "wave", "Another character"], "a walk can be improved too");
  await p.chat.hear("wave");
  assert.deepEqual(p.offers(), ["Make it better", "wave", "Another character"]);
  await p.chat.hear("Make it better");
  await p.chat.hear("make it better: faster");
  assert.deepEqual(p.jobs.slice(-2), ["better  again C:/hero.ai", "better faster again C:/hero.ai"]);
});

const dir = mkdtempSync(join(tmpdir(), "gotmotion-"));
after(() => rmSync(dir, { recursive: true, force: true }));

test("the link starts a worker, follows its steps, and notices when it dies", async () => {
  mkdirSync(join(dir, "app", "panel"), { recursive: true });
  // A stand-in worker. It crashes without a word when asked to "crash".
  writeFileSync(join(dir, "app", "panel", "worker.ts"), `import { readFileSync, writeFileSync } from "node:fs";
const [id, kind, action, old, file] = readFileSync("out/panel/job.txt", "utf8").split("\\n");
if (action === "crash") process.exit(1);
writeFileSync("out/panel/status.txt", [id, "working", 1, "", "Looking", "Testing"].join("\\n"));
await new Promise((r) => setTimeout(r, 900));
writeFileSync("out/preview.png", "x");
writeFileSync("out/panel/status.txt", [id, "done", 2, "wave|jump", kind + " " + file, "Bye"].join("\\n"));`);
  const steps: string[] = [], asked: string[] = [];
  const link = page("after-effects.js").createLink({ root: dir, load: createRequire(import.meta.url), onStep: (s: string) => steps.push(s),
    evaluate: async (s: string) => { asked.push(s); return s.includes("characters") ? "C:\\a b.ai\ta b.ai" : ""; } });
  assert.equal(JSON.stringify(await link.characters()), JSON.stringify([{ file: "C:\\a b.ai", name: "a b.ai" }]));
  const done = await link.run({ kind: "cut", action: "", old: "keep", file: "C:\\a b.ai" });
  assert.deepEqual([done.state, done.text, [...done.ideas].join()], ["done", "cut C:\\a b.ai\nBye", "wave,jump"]);
  assert.match(done.picture, /^file:\/\/\/.*preview\.png\?job\d+$/);
  assert.ok(steps.includes("Testing"));
  const dead = await link.run({ kind: "animate", action: "crash", old: "keep", file: "x" });
  assert.match(dead.text, /stopped unexpectedly/);
  assert.equal(await link.mute(true), true);
  assert.equal(readFileSync(join(dir, "out", "panel", "muted.txt"), "utf8"), "muted");
});

test("the script for After Effects connects, lists characters and says what is wrong", () => {
  const world: any = {};
  class File { exists = true; remove() {} }
  const start = (dir: string | null) => { world.AE_MCP_AGENT = { state: { taskId: 1, lastHeartbeatAt: Date.now(), dir }, tick() {}, stop() {} }; };
  class FootageItem { file: any; constructor(file: any) { this.file = file; } }
  const items = [new FootageItem({ name: "a.ai", fsName: "C:\\a.ai" }), new FootageItem({ name: "b.png", fsName: "C:\\b.png" }), {}];
  let writes: string | null = null;
  runInNewContext(hostScript(connectFunction("C:\\agent.jsx", "C:\\t", "C:\\t\\r")), {
    $: { global: world, evalFile: () => start(writes) }, File, FootageItem, Folder: class { getFiles() { return []; } },
    app: { project: { numItems: items.length, item: (i: number) => items[i - 1] }, scheduleTask: () => 2, cancelTask() {} },
  });
  assert.match(world.GOTMOTION_HOST.wake(), /Allow Scripts to Write Files/);
  assert.equal(world.AE_MCP_AGENT, undefined);
  writes = "x";
  assert.equal(world.GOTMOTION_HOST.wake(), "");
  assert.equal(world.GOTMOTION_HOST.characters(), "C:\\a.ai\ta.ai");
});

test("the page gets the shared words and mascot", () => {
  const window: any = {};
  runInNewContext(sharedScript("C:\\Got Motion"), { window });
  assert.equal(window.GOTMOTION.root, "C:\\Got Motion");
  assert.equal(window.GOTMOTION.wish("please wave!"), "wave");
  assert.equal(window.GOTMOTION.improve("make it better: faster"), "faster");
  assert.match(window.GOTMOTION.hint("moonwalk"), /don't recognise/);
  assert.match(window.GOTMOTION.mascot.snip, /^<svg/);
});
